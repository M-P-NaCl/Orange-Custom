import { preNativeSeedHashes } from '../src/shared/legacySeedHashes';
import { randomBytes, createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { APP_VERSION, BUILD_ID, CONTENT_VERSION, KICKED_MESSAGE, PROTOCOL_VERSION, ROOM_CLEARED_MESSAGE, RULE_VERSION, type Catalog, type ChatMessage, type ClientMessage, type ContentPack, type ContentProposal, type Definition, type GameState, type LobbySeat, type RoomView, type ServerMessage } from '../src/shared/types';
import { canonical, mergePack, upgradeStoredDefinition, unavailableCardIds, upgradePackGraphs, validatePack, validateReferences, fieldEvents } from '../src/shared/content';
import { migrateSubgraphWorks, subgraphTemplateRenameSchema, validateSubgraphTemplate, type SubgraphTemplate } from '../src/shared/graph/subgraphTemplates';
// FB-047：房间分享的判定（版本冲突结算、只读落库）与客户端共用同一份口径。
import { definitionFieldDiff, readOnlyWorks, resolveShareAdoption } from '../src/shared/roomSharing';
import { EVASION_STAT, LEGACY_EVASION_STAT } from '../src/shared/legacyStats';
import { inlineReservesOf } from '../src/shared/inlineReserves';
import { t } from '../src/shared/text';
import { defaultDeck, definitions, samplePack, toCatalog } from '../src/shared/sample';
import { advance, applyCommand, cpuCommand, createGame, getPlayerView, validateDeck, validateStarter } from '../src/engine/game';
import { log, normalizeSavedResources, reconcileMaxHp, removeDisabled, stat, followersOf, followerOwnerById, type Unit } from '../src/engine/helpers';
// FB-076（真人 2026-11-13 22:13）：等待室那块「对局设置」的收口与回显都走这一份（越界夹边界、认不出退回默认）。
import { matchDeckSize, matchStarterAllowed, normalizeMatchSettings, roomMatchSettings, type MatchSettings } from '../src/shared/matchSettings';

interface Session { token: string; id: string; name: string; roomId?: string; admin: boolean; guest?: boolean; recentCommands: string[]; recentChats: number[] }
/** FB-029：每个房间只保留最近这么多条局内聊天（服务端与随包存档都是这个上限）。 */
const CHAT_KEEP = 60;
interface Room {
  id: string; name: string; hostId: string; seats: LobbySeat[]; mapId: string; catalog: Catalog; unavailableCards?: string[];
  /**
   * FB-047：等待室里的分享提案（参与者挑自己工坊里的任意数量作品提交给房间）。
   * 旧版（10 月那批）的 `submissions` 是「整包一扔、房主一键接纳」，本轮换成按作品的 proposals，
   * 不考虑向后兼容：游戏端版本不一致的玩家本来也进不了同一个房间。
   */
  proposals: ContentProposal[]; game?: GameState; suspended?: boolean;
  /** 观战席位（浏览器无需占位即可跟随对局），只留会话 ID，重连凭证自动恢复。 */
  spectators?: { id: string; name: string }[];
  /** 房主设置的思考限时（秒）；超时的待操作由 CPU 接管到本回合结束。 */
  turnTimer?: number;
  /**
   * FB-076（真人 2026-11-13 22:13）：等待室那块「对局设置」（开局星星数量、开局手牌数量、场地事件覆盖）。
   * 随房间存档一起存；旧 `rooms.json` 没这个键 → 读回时按 `DEFAULT_MATCH_SETTINGS`（0 星 / 3 张 / 照地图），
   * 正是那批存档当时的实际行为，所以续局不会因此变局。
   */
  settings?: MatchSettings;
  /** FB-029：局内文字聊天，只保留最近 CHAT_KEEP 条（随房间存档重启后仍在）。 */
  chat?: ChatMessage[];
  pendingTimer?: { choiceId: string; deadline: number };
  timerPresentationWait?: { choiceId: string; since: number };
  takeover?: { playerId: string; chapter: number; turn: number; currentId: string };
  /**
   * FB-074（真人 2026-11-13 22:06：「战斗中，CPU玩家卡住不做选择，导致游戏无法继续」）：
   * 下面 tick() 那道「所有在看的客户端都追平演出才代打」的门控（FB-009 为了不被弹窗卡死加的），
   * 一旦某台浏览器再也追不上（手机切后台后被系统冻住、掉线但没走 close、演出卡在某个弹窗），
   * 整桌 CPU 就永远不动。这里记下「这一条 pending 从什么时候开始被演出挡住」，超过
   * `presentationHoldMs` 就不再等——那台浏览器按 FB-008 的补播口径自己追上，不丢演出。
   */
  presentationHold?: { choiceId: string; since: number };
}
export interface Connection { presenting?: boolean; presented?: { gameId: string; revision: number; seq: number }; send(message: ServerMessage): void; session?: Session; hashes: Set<string>; alive: boolean; guest?: boolean }

// Match the original shipped definitions exactly so edited or imported variants survive upgrades.
const legacySeedHashes = new Set([
  'c463174ead5b405e49a502287dd1e84f3085acd7d8745f01fc64e91715455ad0',
  'fe3e1f7b1aa2149a9d527fb3fbe87ffc25f940549e318cb3a69049d83c64cb63',
  '63bde72b40f75589495a9f88ccaa70c9634cae2f98d32e45925613606fdf0d0f',
  '9199c2856cd040678b244397d3bd63c45a16ff595d75386374a0d3769bfb6f28',
  '4e519b280d2c3ae26ef3b8eadc4d1261ea7fbf7cfe47588e8643a0c200d8768b',
  '3981292e0261b6743b5efb5c7da27aca272059bb427943ca31b9371371d9e083',
  '259ce59b11f300f008e3d53b734d2f658943e32554a2b7f70a1805015b96ae96',
  '51a90f1a921b0d34dd3d987ea42f41ffb02f7d48fce7d08bcd3a1f171a5bee87',
  '2772a151598da811951a7ff0eecb88265ed558307bbf1750649252b187a461d2',
  'fe9c9efa8905ce4e24557e25d6820b611dfc5f040e0d4e311f54875a78885aff',
  '8be8617727d98e04c884a0282364a95e426ee6cf6a5bd5a765aab0d94f9496d2',
  'd46196529894cde24a9258b7e04096200c5da9f771fdc717923ba3f77d273776',
  'a0d25ef85a93064b2cdaa01064de940a10a3aa33eac57c27a000f47499631887',
  '1892f7cab1cfeb907a0f1268edd8752d0a40c214953cd56f90a36ae1ded8ae1f',
]);
export class RoomManager {
  migrationIssues: { id: string; message: string }[] = [];
  sessions = new Map<string, Session>(); rooms = new Map<string, Room>(); connections = new Map<string, Connection>();
  hostKey: string; library: Catalog; private hashes = new WeakMap<Definition, string>();
  subgraphTemplates: SubgraphTemplate[] = [];
  /**
   * FB-074：演出追平那道门控最多让 CPU 等多久（毫秒），默认 12 秒——远高于一次正常演出的追平耗时
   * （秒级），又远低于最短的思考限时 15 秒（FB-009），所以既不会误伤「客户端正在播战斗演出」，
   * 也不会让一台追不上的浏览器把整桌钉死。环境变量 `FORGE_PRESENTATION_HOLD_MS` 可覆盖，单测靠它压到 0。
   */
  presentationHoldMs: number;
  constructor(public directory: string) {
    mkdirSync(directory, { recursive: true }); this.library = toCatalog(samplePack());
    const hold = process.env.FORGE_PRESENTATION_HOLD_MS;
    this.presentationHoldMs = hold === undefined ? 12_000 : Math.max(0, Math.floor(Number(hold)) || 0);
    const keyPath = join(directory, 'host-key');
    this.hostKey = existsSync(keyPath) ? readFileSync(keyPath, 'utf8') : randomBytes(32).toString('hex');
    if (!existsSync(keyPath)) writeFileSync(keyPath, this.hostKey);
    const path = join(directory, 'rooms.json');
    if (existsSync(path)) {
      try {
        const saved = JSON.parse(readFileSync(path, 'utf8'));
        if (saved.version === APP_VERSION && saved.rules === RULE_VERSION) {
          // FB-029：旧 rooms.json 里的会话没有 recentChats 字段（存档版本号没动），读回来补一个空数组，
          // 否则第一条聊天就会在限流统计上踩 undefined。
          this.sessions = new Map(saved.sessions.map((s: Session) => [s.token, { ...s, admin: false, recentChats: s.recentChats ?? [] }]));
          for (const room of saved.rooms as Room[]) {
            room.suspended = true; room.seats.forEach(s => s.connected = false);
            for (const catalog of [room.catalog, room.game?.catalog]) {
              if (!catalog) continue;
              for (const group of [catalog.cards, catalog.characters, catalog.maps, catalog.reserves ?? {}, catalog.subgraphs ?? {}]) {
                for (const [id, definition] of Object.entries<Definition>(group)) {
                  (group as Record<string, Definition>)[id] = upgradeStoredDefinition(definition) as Definition;
                }
              }
              // 未编辑过的内置作品副本一律刷新为当前内置版本：既包括当年发布的原始写法，
              // 也包括迁移过图、或因旧语句被清理而效果清空的旧副本（按哈希精确判定，用户编辑过的不受影响）。
              const shipped = new Map(definitions(this.library).map(definition => [definition.id, definition]));
              for (const group of [catalog.cards, catalog.characters, catalog.maps, catalog.reserves ?? {}, catalog.subgraphs ?? {}]) {
                for (const [id, definition] of Object.entries<Definition>(group)) {
                  const current = shipped.get(id);
                  if (current && (legacySeedHashes.has(this.hash(definition)) || preNativeSeedHashes.has(this.hash(definition)))) (group as Record<string, Definition>)[id] = current;
                }
              }
            }
            if (room.game) {
              delete (room.game as GameState & { activeEffects?: unknown }).activeEffects;
              // FB-138：随从实例也走同一条续局清理（状态迁移、失效状态过滤、生命上限与无穷档归一）。
              for (const unit of [...room.game.players, ...room.game.npcs, ...followersOf(room.game)] as Unit[]) {
                // 旧房间的闪避修正仍写作 eva，续局前统一到 evd。
                unit.statuses = unit.statuses.map(status => status.stat === LEGACY_EVASION_STAT ? { ...status, stat: EVASION_STAT } : status);
                const previousMax = Number(stat(room.game, unit.id, 'maxHp'));
                unit.statuses = unit.statuses.filter(status => !/^s\d+$/.test(status.id));
                reconcileMaxHp(room.game, unit, previousMax);
                normalizeSavedResources(unit);
              }
              for (const id of unavailableCardIds(room.game.catalog)) {
                removeDisabled(room.game, id);
                // FB-054：卡内储备不再只有卡片有，续局禁用清单里也要按「卡片或角色」去找那一层。
                for (const reserve of inlineReservesOf(room.game.catalog.cards[id] ?? room.game.catalog.characters[id])) {
                  if (!room.game.disabled.includes(reserve.id)) room.game.disabled.push(reserve.id);
                }
              }
              const pending = room.game.pending;
              if (pending?.kind === 'defense') pending.options = pending.options.map(option => option.value === LEGACY_EVASION_STAT ? { ...option, value: EVASION_STAT } : option);
              if (pending && ['standby', 'battleCard', 'discard'].includes(pending.kind)) {
                // FB-138：随从替战那次选卡的主人就是它的拥有者——选项按主人手牌过滤。
                const holder = room.game.players.find(p => p.id === pending.actor) ?? followerOwnerById(room.game, pending.actor);
                const hand = holder?.hand ?? [];
                pending.options = pending.options.filter(option => option.value === 'move' || option.value === 'skip' || hand.some(card => card.uid === option.value));
                if (pending.kind === 'discard' && !pending.options.length) { delete room.game.pending; room.game = advance(room.game); }
              }
            }
            for (const proposal of room.proposals ??= []) {
              proposal.pack = migrateSubgraphWorks({ ...proposal.pack, definitions: proposal.pack.definitions.map(definition => upgradeStoredDefinition(definition) as Definition) }, room.catalog).pack;
              // 提案项的哈希随载入重算（服务端 hash 与客户端 contentHash 同一口径：canonical 的 SHA-256）。
              proposal.items = proposal.pack.definitions.map(definition => ({ definition, hash: this.hash(definition) }));
            }
            room.proposals = room.proposals.filter(proposal => proposal.items.length);
            room.catalog = toCatalog(migrateSubgraphWorks({ format: 'orange-forge', version: CONTENT_VERSION, name: room.name, definitions: definitions(room.catalog) }).pack);
            // 载入时清理未交还的思考限时接管：有席位的真人恢复为自己操作（纯 CPU 席位 id 不在 seats 里，保持不变）。
            room.takeover = undefined; room.pendingTimer = undefined; room.timerPresentationWait = undefined;
            if (room.game) room.game.players.forEach(p => { if (p.cpu && room.seats.some(seat => seat.id === p.id)) p.cpu = false; });
            this.checkRoomCards(room);
            room.game?.players.forEach(p => { if (!p.cpu) p.disconnected = true; }); this.rooms.set(room.id, room);
          }
        }
      } catch (error) { console.error(t('server.save.restore_failed_prefix'), error); }
    }
    const libraryPath = join(directory, 'library.json');
    if (existsSync(libraryPath)) {
      try {
        const raw = JSON.parse(readFileSync(libraryPath, 'utf8'));
        const migrated = migrateSubgraphWorks(validatePack({ ...raw, subgraphTemplates: undefined }, true));
        const saved = migrated.pack;
        const templates = Array.isArray(raw.subgraphTemplates) ? raw.subgraphTemplates.map(validateSubgraphTemplate) : [];
        this.subgraphTemplates = [...new Map([...templates, ...migrated.templates].map(template => [template.id, template])).values()];
        if (raw.complete === true) {
          const seedById = new Map(definitions(this.library).map(definition => [definition.id, definition]));
          saved.definitions = saved.definitions.map(definition => (legacySeedHashes.has(this.hash(definition)) || preNativeSeedHashes.has(this.hash(definition)))
            ? seedById.get(definition.id) ?? definition : definition);
          const restored = toCatalog(saved);
          validateReferences(restored, unavailableCardIds(restored));
          this.library = restored;
        } else {
          saved.definitions = saved.definitions.filter(definition => !(legacySeedHashes.has(this.hash(definition)) || preNativeSeedHashes.has(this.hash(definition))));
          const restored = toCatalog({ ...saved, definitions: [...definitions(this.library).filter(definition => !saved.definitions.some(item => item.id === definition.id)), ...saved.definitions] });
          validateReferences(restored, unavailableCardIds(restored));
          this.library = restored;
        }
        if (migrated.changed) {
          const backup = `${libraryPath}.pre-subgraph-templates.bak`;
          if (!existsSync(backup)) copyFileSync(libraryPath, backup);
          this.persistLibrary(this.library);
        }
      } catch (error) { this.migrationIssues.push({ id: 'library', message: t('server.save.library_failed_detail', { path: libraryPath, error: String(error) }) }); console.error(t('server.save.library_failed_prefix'), error); }
    }
    // Upgrade authoring content only. Frozen catalogs in saved matches retain their old interpreter path.
    for (const definition of definitions(this.library)) {
      try {
        const upgraded = upgradePackGraphs({ format: 'orange-forge', version: CONTENT_VERSION, name: definition.name, definitions: [definition] }).definitions[0];
        const group = definition.kind === 'card' ? this.library.cards : definition.kind === 'character' ? this.library.characters : definition.kind === 'map' ? this.library.maps : (definition.kind === 'reserve' || definition.kind === 'global') ? this.library.reserves ??= {} : definition.kind === 'active' ? this.library.actives ??= {} : this.library.subgraphs ??= {};
        (group as Record<string, Definition>)[definition.id] = upgraded;
      } catch (error) { this.migrationIssues.push({ id: definition.id, message: error instanceof Error ? error.message : t('server.save.migration_failed') }); }
    }
  }
  hash(d: Definition) { let hash = this.hashes.get(d); if (!hash) { hash = createHash('sha256').update(canonical(d)).digest('hex'); this.hashes.set(d, hash); } return hash; }
  save() {
    const path = join(this.directory, 'rooms.json');
    writeFileSync(`${path}.tmp`, JSON.stringify({ version: APP_VERSION, rules: RULE_VERSION, sessions: [...this.sessions.values()], rooms: [...this.rooms.values()] }));
    renameSync(`${path}.tmp`, path);
  }
  // 清空「已保存房间」：按本机记住的席位凭证删除对应房间，未结束的对局一并中止。
  clearRooms(tokens: string[]) {
    const ids = new Set<string>();
    for (const token of tokens) { const roomId = this.sessions.get(token)?.roomId; if (roomId) ids.add(roomId); }
    let deleted = 0;
    for (const id of ids) {
      const room = this.rooms.get(id); if (!room) continue;
      for (const seat of room.seats) {
        const connection = this.connections.get(seat.id); if (!connection?.session) continue;
        delete connection.session.roomId;
        connection.send({ type: 'error', message: ROOM_CLEARED_MESSAGE });
      }
      for (const session of this.sessions.values()) if (session.roomId === id) delete session.roomId;
      this.rooms.delete(id); deleted++;
    }
    // 客户端不再记住这些凭证，对应会话也随之失效，避免 rooms.json 只增不减。
    for (const token of tokens) this.sessions.delete(token);
    this.save();
    return deleted;
  }
  saveLibrary(pack: ContentPack) {
    const migrated = migrateSubgraphWorks(validatePack(pack), this.library);
    const next = migrated.pack.definitions.length
      ? mergePack(this.library, validatePack(upgradePackGraphs(migrated.pack)), true) : this.library;
    this.persistLibrary(next, [...new Map([...this.subgraphTemplates, ...migrated.templates].map(template => [template.id, template])).values()]);
    this.migrationIssues = this.migrationIssues.filter(issue => !pack.definitions.some(d => d.id === issue.id));
  }
  deleteLibrary(ids: string[]) {
    const selected = new Set(ids);
    const previous = definitions(this.library);
    const remaining = previous.filter(definition => !selected.has(definition.id));
    if (previous.length - remaining.length !== selected.size) throw new Error(t('server.library.works_missing'));
    const next = toCatalog({ format: 'orange-forge', version: CONTENT_VERSION, name: t('server.library.pack_name'), definitions: remaining });
    validateReferences(next, unavailableCardIds(this.library));
    if (!Object.keys(next.maps).length || !Object.values(next.characters).some(character => character.role === 'player') || defaultDeck(next).length !== 10) {
      throw new Error(t('server.library.minimum_content'));
    }
    this.persistLibrary(next);
  }
  saveSubgraphTemplate(input: unknown) {
    const templates = (Array.isArray(input) ? input : [input]).map(validateSubgraphTemplate);
    this.persistLibrary(this.library, [...new Map([...this.subgraphTemplates, ...templates].map(template => [template.id, template])).values()]);
  }
  renameSubgraphTemplate(input: unknown) {
    const { id, displayName } = subgraphTemplateRenameSchema.parse(input);
    const existing = this.subgraphTemplates.find(item => item.id === id);
    if (!existing) throw new Error(t('subgraph.template_missing'));
    const next = displayName && displayName !== existing.name ? displayName : undefined;
    if (existing.displayName === next) return;
    this.persistLibrary(this.library, this.subgraphTemplates.map(item => item.id === id ? { ...item, displayName: next } : item));
  }
  deleteSubgraphTemplate(id: string) {
    this.persistLibrary(this.library, this.subgraphTemplates.filter(item => item.id !== id));
  }
  private persistLibrary(next: Catalog, templates = this.subgraphTemplates) {
    const path = join(this.directory, 'library.json');
    if (existsSync(path) && !existsSync(`${path}.pre-nodes.bak`) && definitions(next).some(d => d.effectGraph)) copyFileSync(path, `${path}.pre-nodes.bak`);
    writeFileSync(`${path}.tmp`, JSON.stringify({ format: 'orange-forge', version: CONTENT_VERSION, name: t('server.library.pack_name'), complete: true, definitions: definitions(next), subgraphTemplates: templates }));
    renameSync(`${path}.tmp`, path);
    this.library = next;
    this.subgraphTemplates = templates;
  }
  handle(connection: Connection, message: ClientMessage) {
    if (message.type === 'ping') { connection.send({ type: 'pong' }); return; }
    if (message.type === 'hello') {
      if (message.protocol !== PROTOCOL_VERSION || message.rules !== RULE_VERSION || message.build !== BUILD_ID) throw new Error(t('server.hello.version_mismatch'));
      if (connection.session) throw new Error(t('server.hello.already_authenticated'));
      let session = message.token ? this.sessions.get(message.token) : undefined;
      if (session && !!session.guest !== !!connection.guest) throw new Error(t('server.hello.token_kind_mismatch'));
      if (!session) { session = { id: `u-${randomBytes(8).toString('hex')}`, token: randomBytes(32).toString('hex'), name: message.name.trim().slice(0, 24) || t('server.hello.default_name'), admin: false, guest: !!connection.guest, recentCommands: [], recentChats: [] }; this.sessions.set(session.token, session); }
      session.admin = !session.guest && message.hostKey === this.hostKey; session.name = message.name.trim().slice(0, 24) || session.name;
      const previous = this.connections.get(session.id); if (previous) { previous.session = undefined; previous.send({ type: 'error', message: t('server.hello.seat_taken_elsewhere') }); }
      connection.session = session; this.connections.set(session.id, connection);
      connection.send({ type: 'welcome', token: session.token, playerId: session.id, roomId: this.rooms.get(session.roomId ?? '')?.id, rooms: session.guest ? [] : [...this.rooms.values()].map(r => ({ id: r.id, name: r.name, count: r.seats.length, running: !!r.game && !r.game.ended })) });
      if (session.roomId) {
        const room = this.rooms.get(session.roomId);
        if (room) {
          const seat = room.seats.find(s => s.id === session.id); if (seat) seat.connected = true;
          if (session.id === room.hostId) room.suspended = false;
          if (room.game) room.game.capturePresentation = true;
          const p = room.game?.players.find(p => p.id === session.id); if (p) p.disconnected = false;
          this.broadcast(room);
        } else delete session.roomId;
      }
      this.save(); return;
    }
    const session = connection.session; if (!session) throw new Error(t('server.session.not_connected'));
    // FB-047：网页访客（手机 / 邀请链接那张页）没有自己的作品库，只能用房内已有内容构筑与游戏，
    // 连「提交提案」都不给（提案来自提交者自己的工坊，访客那份本来就在房主这台机上）。
    if (session.guest && !['catalog', 'join', 'watch', 'leave', 'configure', 'command', 'chat', 'presented'].includes(message.type)) throw new Error(t('server.session.guest_limited'));
    if (message.type === 'catalog') { connection.hashes = new Set(message.hashes.slice(0, 2048)); const room = this.rooms.get(session.roomId ?? ''); if (room) this.broadcast(room); return; }
    if (message.type === 'create') {
      if (!session.admin) throw new Error(t('server.session.host_only'));
      if (session.roomId) throw new Error(t('server.session.leave_first'));
      if (this.rooms.size >= 16) throw new Error(t('server.room.limit_reached'));
      const id = randomBytes(3).toString('hex').toUpperCase(); const catalog = structuredClone(this.library);
      const room: Room = { id, name: message.name.trim().slice(0, 40) || t('server.room.default_name'), hostId: session.id, seats: [], mapId: Object.keys(catalog.maps)[0], catalog, proposals: [] };
      this.rooms.set(id, room); this.join(session, room); this.broadcast(room); this.save(); return;
    }
    if (message.type === 'join') {
      const id = message.roomId.trim().toUpperCase();
      if (session.roomId === id) return;
      if (session.roomId) throw new Error(t('server.session.leave_first'));
      const room = this.rooms.get(id); if (!room) throw new Error(t('server.room.not_found'));
      if (room.game && !room.game.ended) throw new Error(t('server.room.started_rejoin'));
      if (room.seats.length >= 8) throw new Error(t('server.room.full'));
      this.join(session, room); this.broadcast(room); this.save(); return;
    }
    if (message.type === 'watch') {
      // FB-008：观战不占席位；对局开始前后都能进入，界面只读跟随。
      const id = message.roomId.trim().toUpperCase();
      const room = this.rooms.get(id); if (!room) throw new Error(t('server.room.not_found'));
      if (session.roomId && session.roomId !== id) throw new Error(t('server.session.leave_first'));
      if (room.seats.some(seat => seat.id === session.id)) { session.roomId = id; this.broadcast(room); return; }
      room.spectators ??= [];
      if (!room.spectators.some(spectator => spectator.id === session.id)) {
        if (room.spectators.length >= 16) throw new Error(t('server.room.spectator_limit'));
        room.spectators.push({ id: session.id, name: session.name });
      }
      session.roomId = room.id;
      this.broadcast(room); this.save(); return;
    }
    const room = this.rooms.get(session.roomId ?? ''); if (!room) throw new Error(t('server.session.need_room'));
    if (message.type === 'presented') {
      if (room.game?.id !== message.gameId) return;
      connection.presenting = message.watching;
      if (message.revision === room.game.revision && message.seq === (room.game.events.at(-1)?.seq ?? 0)) connection.presented = message;
      return;
    }
    if (message.type === 'leave') {
      // 观战席位离开：不碰席位与对局，只摘掉观战记录。
      if (!room.seats.some(seat => seat.id === session.id) && room.spectators?.some(spectator => spectator.id === session.id)) {
        room.spectators = room.spectators.filter(spectator => spectator.id !== session.id);
        delete session.roomId;
        this.broadcast(room); this.save(); return;
      }
      if (room.game && !room.game.ended) { const p = room.game.players.find(p => p.id === session.id); if (p) p.disconnected = true; }
      else room.seats = room.seats.filter(p => p.id !== session.id);
      if (!room.game || room.game.ended) {
        delete session.roomId;
        if (room.hostId === session.id) { for (const other of [...this.sessions.values()]) if (other.roomId === room.id) delete other.roomId; this.rooms.delete(room.id); }
      }
      this.broadcast(room); this.save(); return;
    }
    if (message.type === 'kick') {
      // FB-007：房主踢出房间内玩家 / 观众；对局进行中不能移出玩家席位。
      this.requireHost(session, room);
      if (message.playerId === room.hostId) throw new Error(t('server.room.host_cannot_be_kicked'));
      const seat = room.seats.find(s => s.id === message.playerId);
      if (seat) {
        if (room.game && !room.game.ended) throw new Error(t('server.room.no_kick_after_start'));
        room.seats = room.seats.filter(s => s.id !== seat.id);
      } else {
        if (!room.spectators?.some(spectator => spectator.id === message.playerId)) throw new Error(t('server.room.player_not_in_room'));
        room.spectators = room.spectators.filter(spectator => spectator.id !== message.playerId);
      }
      for (const other of this.sessions.values()) if (other.id === message.playerId && other.roomId === room.id) delete other.roomId;
      const target = this.connections.get(message.playerId);
      if (target?.session?.id === message.playerId) target.send({ type: 'error', message: KICKED_MESSAGE });
      this.broadcast(room); this.save(); return;
    }
    if (message.type === 'timer') {
      // FB-009：房主设置房间思考限时（秒，0 关闭）；对局中改设置立即生效。
      this.requireHost(session, room);
      const seconds = Math.max(0, Math.min(120, Math.trunc(message.seconds)));
      room.turnTimer = seconds > 0 ? seconds : undefined;
      this.restoreTakeover(room);
      delete room.pendingTimer;
      delete room.timerPresentationWait;
      this.broadcast(room); this.save(); return;
    }
    if (message.type === 'matchSettings') {
      // FB-076（真人 2026-11-13 22:13：「新增一个用于设置的模块或弹窗……新增开局星星数量、开局手卡数量、
      // 场景事件（覆盖地图的对应配置，默认和地图配置一样）」）：只有房主能改，且**开局之后锁死**——
      // 与 FB-047 内容提案、FB-044 那几处同一口径（要改就重开一局），所以这份设置只出现在等待室快照里，
      // 不进对局中的消息面，也不需要新的广播形状。思考限时不在这条里，仍走上面现成的 timer 消息。
      this.requireHost(session, room);
      if (room.game) throw new Error(t('server.room.settings_after_start'));
      const next = normalizeMatchSettings(message.settings);
      // 场地事件只认这份枚举里的项；越界数字在上面 normalize 时已经夹到边界，不在这里再判死。
      for (const event of next.fieldEvents ?? []) if (!fieldEvents.includes(event)) throw new Error(t('server.room.field_event_unknown'));
      // FB-089（真人 2026-11-23 10:43）：20 张那一档得这套内容**凑得出来**——补位 CPU 也按同一档凑卡组，
      // 凑不满的话开局会在 `validateDeck` 当场炸，房主只看到一句「每位玩家需要携带恰好 20 张」，
      // 那太难懂，所以在房主改这一档的这一刻就按房间目录现算一次，明说差在哪。
      if (next.deckSize === 20 && defaultDeck(room.catalog, room.unavailableCards ?? [], 20).length < 20) throw new Error(t('server.room.deck_size_unfillable', { p0: 20 }));
      // 牌位一改，凑不满新档位的席位当场退回「没准备」（与 FB-047 内容变化时 `checkRoomCards` 那一条同一个做法）：
      // 不然席位会带着 10 / 20 的卡组挂着「已准备」，房主点开始才撞在硬校验上。
      const deckSizeChanged = matchDeckSize(room.settings) !== next.deckSize;
      // DEV-205（真人 2026-12-15）：「允许使用起步卡」关掉、或开局手卡数量改成 0 之后，起步槽这一局
      // 就不能用了——席位上已经投的那张当场清掉并退回「没准备」（与牌位一改的口径同一个做法），
      // 不然席位会带着一张界面禁用了却删不掉的起步卡挂着「已准备」。
      const starterAllowedChanged = matchStarterAllowed(room.settings) !== matchStarterAllowed(next);
      room.settings = next;
      if (deckSizeChanged) for (const seat of room.seats) if (seat.deck.length !== next.deckSize) seat.ready = false;
      if (starterAllowedChanged) for (const seat of room.seats) if (seat.starter) { seat.starter = undefined; seat.ready = false; }
      this.broadcast(room); this.save(); return;
    }
    if (message.type === 'chat') {
      // FB-029：局内文字聊天。真人席位与观战都能发，房主掉线也不影响（聊天不依赖房主在线）。
      // 放在「本局内容已经固定」那道闸门之前：对局进行中同样要能发消息。
      // 清洗：折行压成空格、掐到 200 字；只保留最近 60 条，随房间存档重启后仍在，但不会无限增长。
      const text = message.text.replace(/\s+/g, ' ').trim().slice(0, 200);
      if (!text) { this.broadcast(room); return; }
      const now = Date.now();
      // 每个会话 10 秒内最多 5 条：防止刷屏把每次房间快照的体积打上去。
      session.recentChats = session.recentChats.filter(at => now - at < 10_000);
      if (session.recentChats.length >= 5) throw new Error(t('server.room.chat_too_fast'));
      session.recentChats.push(now);
      room.chat = [...(room.chat ?? []), { id: randomBytes(6).toString('hex'), from: session.id, name: session.name, text, at: now }].slice(-CHAT_KEEP);
      this.broadcast(room); this.save(); return;
    }
    if (message.type === 'command') {
      if (!room.game || room.suspended) throw new Error(t('server.room.command_before_start'));
      if (session.recentCommands.includes(message.command.id)) { this.broadcast(room); return; }
      room.game = applyCommand(room.game, session.id, message.command);
      session.recentCommands.push(message.command.id); if (session.recentCommands.length > 256) session.recentCommands.shift();
      this.broadcast(room); this.save(); return;
    }
    if (room.game && !room.game.ended) throw new Error(t('server.room.content_frozen'));
    if (message.type === 'configure') {
      if (!Object.hasOwn(room.catalog.characters, message.characterId) || room.catalog.characters[message.characterId].role !== 'player') throw new Error(t('server.room.character_unavailable'));
      // FB-089：要凑满几张由房主的「卡组数量」决定（默认 10，与这条之前的行为一致）。
      validateDeck(room.catalog, message.deck, message.ready, room.unavailableCards, matchDeckSize(room.settings));
      // DEV-205：起步槽与卡组相独立——这一张只要「存在、是起步卡、本局允许投」，不占卡组牌位。
      validateStarter(room.catalog, message.starter, room.unavailableCards ?? [], matchStarterAllowed(room.settings));
      const seat = room.seats.find(p => p.id === session.id)!; seat.characterId = message.characterId; seat.deck = message.deck; seat.starter = message.starter; seat.ready = message.ready;
    }
    if (message.type === 'map') { this.requireHost(session, room); if (!Object.hasOwn(room.catalog.maps,message.mapId)) throw new Error(t('server.room.map_not_found')); room.mapId = message.mapId; room.seats.forEach(s => s.ready = false); }
    // FB-047 ①：参与者挑自己工坊里的任意数量作品提交给房间（房主本轮没有提交入口）。
    if (message.type === 'propose') {
      const original = validatePack(message.pack);
      const pack = migrateSubgraphWorks(original, room.catalog).pack;
      const ids = [...new Set(message.ids)];
      if (!ids.length) throw new Error(t('server.share.nothing_selected'));
      if (room.proposals.filter(proposal => proposal.authorId === session.id).length >= 4) throw new Error(t('server.share.too_many_pending'));
      if (room.proposals.length >= 16) throw new Error(t('server.share.room_queue_full'));
      const byId = new Map(pack.definitions.map(definition => [definition.id, definition]));
      if (ids.some(id => !original.definitions.some(definition => definition.id === id))) throw new Error(t('server.share.work_missing'));
      const picked = ids.map(id => byId.get(id)).filter((definition): definition is Definition => !!definition);
      if (!picked.length) throw new Error(t('server.share.nothing_selected'));
      // 打包前按 ID 排序，同一批勾选每次提交的内容与哈希都一致。
      const chosen = picked.sort((left, right) => left.id.localeCompare(right.id));
      // 引用缺口：提交进来的卡片若既在提案里找不到被引用的作品、房间里也没有，
      // 房主接纳后会被 checkRoomCards 判成损坏卡、从构筑与卡组里消失——这里先拦住，
      // 并说明还缺哪几项（房间本身已有的损坏卡不算在这次提交头上）。
      const probe = toCatalog({ format: 'orange-forge', version: CONTENT_VERSION, name: pack.name, definitions: [...definitions(room.catalog), ...chosen] });
      const broken = new Set(unavailableCardIds(probe));
      const missing = chosen.filter(definition => definition.kind === 'card' && broken.has(definition.id)).map(definition => definition.name);
      if (missing.length) throw new Error(t('server.share.broken_references', { names: `${missing.slice(0, 4).join('、')}${missing.length > 4 ? '…' : ''}` }));
      const items = chosen.map(definition => ({ definition, hash: this.hash(definition) }));
      room.proposals.push({ id: randomBytes(8).toString('hex'), authorId: session.id, authorName: session.name, pack: { ...pack, definitions: chosen }, items, submittedAt: Date.now() });
      this.broadcast(room); this.save();
      connection.send({ type: 'notice', message: t('server.share.notice_submitted', { count: items.length }) });
      return;
    }
    // FB-047 ②：只有房主能处理提案，而且当场决定落点——加入本局房间 / 加入自己工坊（后者一律只读）。
    if (message.type === 'proposeRespond') {
      this.requireHost(session, room);
      const proposal = room.proposals.find(entry => entry.id === message.proposalId);
      if (!proposal) throw new Error(t('server.share.proposal_gone'));
      if (!message.accept) {
        room.proposals = room.proposals.filter(entry => entry.id !== message.proposalId);
        this.broadcast(room); this.save();
        connection.send({ type: 'notice', message: t('server.share.notice_rejected', { author: proposal.authorName, count: proposal.items.length }) });
        return;
      }
      const wanted = new Set(message.items ?? proposal.items.map(entry => entry.definition.id));
      const roomWorks = new Map(definitions(room.catalog).map(definition => [definition.id, definition]));
      const targetWorks = message.target === 'workshop' ? new Map(definitions(this.library).map(item => [item.id, item])) : roomWorks;
      const selected = proposal.items.filter(entry => wanted.has(entry.definition.id));
      if (!selected.length) throw new Error(t('server.share.nothing_checked'));
      const resolved = resolveShareAdoption(
        selected.map(entry => ({ definition: entry.definition, proposalId: proposal.id, hash: entry.hash })),
        message.adopt ?? {},
        [
          ...selected.filter(entry => (message.keepBothCopies ?? []).includes(entry.definition.id)).map(entry => ({ definition: entry.definition, proposalId: proposal.id })),
          // 「保留双方」也可能是保住房里那一版：把房内那版复制成新 ID，提案这版占住原 ID。
          ...[...new Set(message.adoptRoomAsCopies ?? [])].filter(id => roomWorks.has(id) && wanted.has(id)).map(id => ({ definition: roomWorks.get(id)!, proposalId: 'room' })),
        ],
      );
      const copiedFrom = new Map(resolved.copiedFrom.map(copy => [copy.from, copy]));
      let catalogChanged = false;
      if (message.target !== 'workshop') {
        const worksIn = resolved.definitions.filter(definition => {
          const current = roomWorks.get(definition.id);
          // 房内已是同一份内容（哈希一致）就不必重新落一次，省得版本号白涨。
          return !current || this.hash(current) !== this.hash(definition);
        });
        if (worksIn.length || resolved.copiedFrom.length) {
          room.catalog = mergePack(room.catalog, { format: 'orange-forge', version: CONTENT_VERSION, name: t('server.share.pack_name', { author: proposal.authorName }), definitions: worksIn }, true);
          this.checkRoomCards(room);
          room.seats.forEach(seat => { seat.ready = false; });
          catalogChanged = true;
        }
      }
      let workshopWritten = false;
      let overwroteEditable: string[] = [];
      if (message.target === 'workshop') {
        const items = resolved.definitions.filter(definition => wanted.has(definition.id) || copiedFrom.has(definition.id));
        overwroteEditable = items
          .filter(definition => { const current = targetWorks.get(definition.id); return current && !current.locked; })
          .map(definition => definition.name);
        // 一律只读：经房间分享进房主工坊的作品不能编辑 / 复制 / 再导出（FB-040 的 locked 面）。
        this.saveLibrary({ format: 'orange-forge', version: CONTENT_VERSION, name: t('server.share.workshop_pack_name'), definitions: readOnlyWorks(items) });
        workshopWritten = true;
      }
      room.proposals = room.proposals.filter(entry => entry.id !== message.proposalId);
      this.broadcast(room); this.save();
      const parts: string[] = [];
      if (catalogChanged) parts.push(t('server.share.notice_added_room', { count: resolved.definitions.length }) + (resolved.copiedFrom.length ? t('server.share.notice_added_room_copies', { count: resolved.copiedFrom.length }) : ''));
      if (workshopWritten) parts.push(t('server.share.notice_added_workshop', { count: resolved.definitions.length }));
      if (overwroteEditable.length) parts.push(t('server.share.notice_overwrote_editable', { count: overwroteEditable.length, names: `${overwroteEditable.slice(0, 4).join('、')}${overwroteEditable.length > 4 ? '…' : ''}` }));
      connection.send({ type: 'notice', message: parts.join(t('server.share.notice_separator')) || t('server.share.nothing_adoptable') });
      return;
    }
    // FB-047 ③：房主从房间整体作品里挑一批进自己工坊，与提案完全独立；同样一律只读。
    if (message.type === 'roomToWorkshop') {
      this.requireHost(session, room);
      const ids = [...new Set(message.ids)];
      if (!ids.length) throw new Error(t('server.share.nothing_checked'));
      const roomWorks = new Map(definitions(room.catalog).map(definition => [definition.id, definition]));
      const selected = ids.map(id => roomWorks.get(id)).filter((definition): definition is Definition => !!definition);
      if (selected.length !== ids.length) throw new Error(t('server.share.work_not_in_room'));
      const libraryWorks = new Map(definitions(this.library).map(item => [item.id, item]));
      const picked = selected;
      const overwroteEditable = picked.filter(definition => { const current = libraryWorks.get(definition.id); return current && !current.locked; }).map(definition => definition.name);
      this.saveLibrary({ format: 'orange-forge', version: CONTENT_VERSION, name: t('server.share.room_pack_name'), definitions: readOnlyWorks(picked) });
      this.save();
      const parts = [t('server.share.notice_room_to_workshop', { count: picked.length })];
      if (overwroteEditable.length) parts.push(t('server.share.notice_room_overwrote', { count: overwroteEditable.length, names: `${overwroteEditable.slice(0, 4).join('、')}${overwroteEditable.length > 4 ? '…' : ''}` }));
      connection.send({ type: 'notice', message: parts.join('；') });
      return;
    }
    if (message.type === 'start') {
      this.requireHost(session, room);
      if (room.seats.some(s => !s.ready || !s.connected)) throw new Error(t('server.room.start_needs_ready'));
      const seed = randomBytes(4).readUInt32LE();
      // FB-076：开局星星数量、开局手牌数量与场地事件覆盖从这里进引擎（房主没改过就是默认那份，
      // 与这条之前的行为一致）。野怪与 Boss 的星星不看这份，它们读自己作品里的「起始持有星星」。
      room.game = createGame(room.catalog, room.mapId, room.seats.map(s => ({ id: s.id, name: s.name, characterId: s.characterId, deck: s.deck, starter: s.starter })), seed, room.id, true, roomMatchSettings(room.settings));
      room.suspended = false;
    }
    this.broadcast(room); this.save();
  }
  private requireHost(session: Session, room: Room) { if (session.id !== room.hostId) throw new Error(t('server.session.host_only_action')); }
  private checkRoomCards(room: Room) {
    const unavailable = unavailableCardIds(room.catalog);
    room.unavailableCards = unavailable;
    for (const seat of room.seats) {
      const deck = seat.deck.filter(id => !unavailable.includes(id));
      if (deck.length !== seat.deck.length) { seat.deck = deck; seat.ready = false; }
      // DEV-205：起步卡也按同一份失效清单清（清掉就退回「没准备」，与卡组同一条口径）。
      if (seat.starter && unavailable.includes(seat.starter)) { seat.starter = undefined; seat.ready = false; }
    }
  }
  private join(session: Session, room: Room) {
    this.checkRoomCards(room);
    session.roomId = room.id; const character = Object.values(room.catalog.characters).find(c => c.role === 'player')!;
    // FB-028：真人席位进门不再预填一副默认卡组。原先是 defaultDeck（正好 10 张），
    // 想自己构筑就得先把这 10 张逐张减掉，比从零开始还麻烦；现在默认一张都不选，
    // 选满 10 张才能「我准备好了」，开局时 createGame 那边仍然硬校验 10 张（CPU 补位照旧用默认卡组）。
    room.seats.push({ id: session.id, name: session.name, characterId: character.id, deck: [], connected: true, ready: false });
  }
  broadcast(room: Room) {
    const defs = definitions(room.catalog); const hashes = defs.map(d => this.hash(d));
    const seatIds = new Set(room.seats.map(seat => seat.id));
    const audience: { connection: Connection; viewer: string; seat?: LobbySeat }[] = [];
    for (const seat of room.seats) {
      const connection = this.connections.get(seat.id);
      if (connection?.session && connection.session.id === seat.id) audience.push({ connection, viewer: seat.id, seat });
    }
    // FB-008：观战连接同样收房间快照；对局视图按公共信息投影（看不到手牌与私有选项）。
    for (const spectator of room.spectators ?? []) {
      if (seatIds.has(spectator.id)) continue;
      const connection = this.connections.get(spectator.id);
      if (connection?.session && connection.session.id === spectator.id) audience.push({ connection, viewer: '' });
    }
    const empty: Catalog = { cards: {}, characters: {}, maps: {} };
    const pending = room.game?.pending;
    // FB-138：随从实例 ID 当 actor 的那几条 pending，计时按它的主人那一席判。
    const pendingActor = pending ? room.game!.players.find(p => p.id === pending.actor) ?? followerOwnerById(room.game!, pending.actor) : undefined;
    const timedPending = !!room.turnTimer && !!pending && !!pendingActor && !pendingActor.cpu && !pendingActor.disconnected;
    for (const { connection, viewer, seat } of audience) {
      const missing = defs.map((definition, i) => ({ hash: hashes[i], definition })).filter(e => !connection.hashes.has(e.hash));
      if (missing.length) { connection.send({ type: 'content', entries: missing }); missing.forEach(e => connection.hashes.add(e.hash)); }
      const game = room.game ? getPlayerView(room.game, viewer) : undefined; if (game) game.catalog = empty;
      const view: RoomView = {
        id: room.id, name: room.name, hostId: room.hostId,
        // DEV-205：起步卡与卡组一样是席位私有——只对本人下发。
        seats: room.seats.map(s => ({ ...s, deck: s.id === seat?.id ? s.deck : [], starter: s.id === seat?.id ? s.starter : undefined })),
        mapId: room.mapId, catalog: empty, unavailableCards: room.unavailableCards,
        // FB-047：待处理提案只发给席位（房主要挑作品与看冲突，提交者要看自己那份的状态）；
        // 每项都带完整定义与内容哈希——房内作品本来就要明文下发给每个客户端，这不额外泄密。
        proposals: !seat || connection.session!.guest ? [] : room.proposals.map(proposal => ({
          id: proposal.id, authorId: proposal.authorId, authorName: proposal.authorName, submittedAt: proposal.submittedAt,
          count: proposal.items.length, status: proposal.status,
          items: proposal.items.map(entry => ({ definition: entry.definition, hash: entry.hash })),
        })),
        game, running: !!room.game && !room.game.ended,
        spectator: !seat,
        ...(room.spectators?.length ? { spectators: room.spectators.map(s => ({ id: s.id, name: s.name })) } : {}),
        // FB-029：聊天记录是公共信息（座位上的手牌、私有选项照样各看各的）。
        ...(room.chat?.length ? { chat: room.chat } : {}),
        ...(room.turnTimer ? { turnTimer: room.turnTimer } : {}),
        // FB-076：等待室里带这份「对局设置」回显（房主没动过也给一份默认值，界面不用再判 undefined）；
        // 开局之后只有真改过才带，对局中的界面不需要它。
        ...(room.game ? (room.settings ? { settings: room.settings } : {}) : { settings: roomMatchSettings(room.settings) }),
        ...(timedPending && room.pendingTimer?.choiceId === pending!.id ? { pendingTimer: { deadline: room.pendingTimer.deadline } } : {}),
      };
      connection.send({ type: 'room', room: view, catalogHashes: hashes });
    }
  }
  disconnect(connection: Connection) {
    const session = connection.session; if (!session || this.connections.get(session.id) !== connection) return;
    this.connections.delete(session.id);
    const room = this.rooms.get(session.roomId ?? ''); if (!room) return;
    const seat = room.seats.find(p => p.id === session.id); if (seat) seat.connected = false;
    const p = room.game?.players.find(p => p.id === session.id); if (p) p.disconnected = true;
    this.broadcast(room); this.save();
  }
  private restoreTakeover(room: Room) {
    const takeover = room.takeover; room.takeover = undefined; delete room.pendingTimer;
    if (!takeover || !room.game) return;
    const p = room.game.players.find(player => player.id === takeover.playerId);
    // 有席位的真人是接管时被置为 CPU 的，交还给本人；纯 CPU 席位不受接管逻辑影响。
    if (p && room.seats.some(seat => seat.id === p.id)) p.cpu = false;
  }

  private awaitingPresentation(game: GameState, seat: LobbySeat) {
    const connection = this.connections.get(seat.id);
    const ack = connection?.presented;
    return connection?.presenting && seat.connected && (!ack || ack.gameId !== game.id || ack.revision !== game.revision || ack.seq !== (game.events.at(-1)?.seq ?? 0));
  }

  tick() {
    for (const room of this.rooms.values()) {
      if (!room.game || room.game.ended || room.suspended) continue;
      const game = room.game;
      // FB-009：超时接管的有效期只到「超时发生的那个回合」结束，回合指针一动就交还控制权。
      if (room.takeover && (game.chapter !== room.takeover.chapter || game.turn !== room.takeover.turn || game.players[game.turn]?.id !== room.takeover.currentId)) {
        this.restoreTakeover(room);
        this.broadcast(room); this.save();
      }
      const pending = game.pending;
      if (!pending) { delete room.pendingTimer; delete room.timerPresentationWait; continue; }
      // FB-138：随从代战 / 随从选卡那几条 pending 的 actor 是随从实例 ID——计时与接管按它的主人那一席判。
      const actor = game.players.find(p => p.id === pending.actor) ?? followerOwnerById(game, pending.actor);
      if (room.turnTimer && actor && !actor.cpu && !actor.disconnected) {
        if (room.pendingTimer?.choiceId !== pending.id) {
          const now = Date.now();
          const seat = room.seats.find(seat => seat.id === actor.id);
          if (seat && this.awaitingPresentation(game, seat)) {
            const wait = room.timerPresentationWait;
            const since = wait?.choiceId === pending.id ? wait.since : now;
            room.timerPresentationWait = { choiceId: pending.id, since };
            if (now - since < this.presentationHoldMs) continue;
          }
          delete room.timerPresentationWait;
          room.pendingTimer = { choiceId: pending.id, deadline: now + room.turnTimer * 1000 };
          // 把截止时间随房间快照下发，界面才能显示一致的倒计时。
          this.broadcast(room);
        }
        else if (Date.now() >= room.pendingTimer.deadline) {
          actor.cpu = true;
          room.takeover = { playerId: actor.id, chapter: game.chapter, turn: game.turn, currentId: game.players[game.turn]?.id ?? actor.id };
          delete room.pendingTimer;
          log(game, t('server.room.cpu_takeover_log', { name: actor.name }), 'info');
          this.broadcast(room); this.save();
          continue;
        }
      } else {
        delete room.pendingTimer;
        delete room.timerPresentationWait;
      }
      const pendingPresentation = room.seats.some(seat => {
        // 思考超时接管的席位：他们浏览器里的演出确认（可能停在手掷骰弹窗上）不参与门控，
        // 否则 CPU 代打会被被接管席位自己的弹窗卡死（FB-009）。
        if (room.takeover?.playerId === seat.id) return false;
        return this.awaitingPresentation(game, seat);
      });
      if (pendingPresentation) {
        // FB-074：这道门控本身是对的（别让 CPU 抢在客户端前面把战斗演出冲掉），错在「无限等」。
        // 记下一条 pending 被挡了多久：没超过 presentationHoldMs 就继续等，超过就不再等、让 CPU 行动，
        // 并对局日志里写一行（只在越过的那一刻写一次，之后每拍不再重复）。那台浏览器缓过来之后
        // 按 FB-008 的补播口径自己追上，演出不会丢。
        const hold = room.presentationHold;
        const since = hold && hold.choiceId === pending.id ? hold.since : Date.now();
        room.presentationHold = { choiceId: pending.id, since };
        if (Date.now() - since < this.presentationHoldMs) continue;
        if (!hold || hold.choiceId !== pending.id) log(game, t('server.room.presentation_hold_released'), 'info');
      } else if (room.presentationHold) room.presentationHold = undefined;
      const cmd = cpuCommand(game); if (!cmd) continue;
      // FB-138：随从实例 ID 当 actor 的那几条，命令落给它的主人那一席（applyCommand 的关卡按主人对）。
      const commandSeat = game.players.find(p => p.id === game.pending!.actor) ?? followerOwnerById(game, game.pending!.actor);
      try { room.game = applyCommand(game, commandSeat ? commandSeat.id : game.pending!.actor, cmd); this.broadcast(room); this.save(); }
      catch (error) { console.error(t('server.room.cpu_failure_prefix'), error); }
    }
  }
}

import { asNumber, displayValue, isInfinite } from '../shared/effectValues';
import { useState } from 'react';
import { Game } from '../components/Play';
import { advance, applyCommand, cpuCommand, createGame, getPlayerView } from '../engine/game';
import { refreshGiftActives, stat, uid } from '../engine/helpers';
import { grantReserve } from '../engine/reserves';
import { defaultDeck, definitions } from '../shared/sample';
import { PANEL_LABELS } from '../shared/labels';
import type { CardInstance, Catalog, Definition, GameState, Player, Task } from '../shared/types';
import { t, tp } from '../shared/text';
import { HelpTip } from '../components/HelpTip';
// DEV-188：沙盒里那几处「挑一件作品」的原生下拉（场景地图、玩家角色、添加手牌）换成通用作品选择窗口。
import { WorkPickerField } from '../components/WorkPicker';

export function initialScene(catalog: Catalog, draft: Definition, mapId: string, seats: number): GameState {
  const setupCatalog = structuredClone(catalog);
  for (const definition of definitions(setupCatalog)) definition.scripts = [];
  if (draft.kind === 'map') setupCatalog.maps[mapId].events = [];
  const characterId = Object.values(catalog.characters).find(character => character.role === 'player')!.id;
  const deck = defaultDeck(catalog);
  const players = Array.from({ length: seats }, (_, index) => ({
    id: `sandbox-${index}`, name: t('workshopx.9292', { p0: index + 1 }),
    characterId: index === 0 && draft.kind === 'character' && draft.role === 'player' ? draft.id : characterId, deck,
  }));
  const state = createGame(setupCatalog, mapId, players, 42, 'workshop-sandbox', true);
  state.catalog = catalog;
  if ((draft.kind === 'reserve' || draft.kind === 'global')) grantReserve(state, draft, state.players[0].id, 3, 1);
  if (draft.kind !== 'card') state.players[0].turns = 0;
  if (draft.kind === 'card') {
    state.players[0].stars = Math.max(20, draft.cost);
    state.players[0].level = draft.level;
    state.players[0].hp = Math.max(1, asNumber(state.players[0].hp) - 2);
    state.players[0].hand.unshift({ uid: uid(state, 'sandbox-card'), definitionId: draft.id, generated: true });
  }
  if (draft.kind === 'character' && draft.role !== 'player' && !state.npcs.some(npc => npc.characterId === draft.id)) {
    state.npcs.push({ id: 'sandbox-opponent', characterId: draft.id, hp: draft.hp, stars: draft.stars ?? 0, statuses: [], boss: draft.role === 'boss', defeats: 0 });
  }
  return state;
}

function runNpcChoices(state: GameState): GameState {
  // Players are manually controlled. Only NPC choices are advanced automatically.
  for (let index = 0; index < 64 && state.pending && !state.players.some(p => p.id === state.pending!.actor); index++) {
    const command = cpuCommand(state);
    if (!command) break;
    state = applyCommand(state, state.pending.actor, command);
  }
  return state;
}

type Phase = 'chapterStart' | 'turnStart' | 'standby' | 'battle' | 'land';
function startScene(scene: GameState, actor: string, phase: Phase, opponent: string): GameState {
  const state = structuredClone(scene);
  // DEV-245：礼物卡的主动效果只在「获得」时刷新过——沙盒把卡片直接塞进手牌（不走抽牌），这里按当前手牌重刷一遍，
  // 于是沙盒里把礼物卡搁进手牌再开局就能测到它附加的主动效果。
  for (const p of state.players) refreshGiftActives(state, p.id);
  const index = state.players.findIndex(player => player.id === actor);
  if (state.players[index].ko) throw new Error(t('workshop.s229'));
  if (phase === 'battle' && (actor === opponent || state.players.find(player => player.id === opponent)?.ko)) {
    throw new Error(t('workshop.s230'));
  }
  state.turn = index;
  state.pending = undefined;
  state.effect = undefined;
  state.battle = undefined;
  state.ended = false;
  state.winner = undefined;
  state.movement = state.movementSteps = state.chainSteps = 0;
  state.players[index].cardsPlayed = 0;
  const entry: Task = phase === 'battle' ? { type: 'beginBattle', player: actor, target: opponent } : { type: phase };
  state.tasks = [entry];
  if (phase === 'chapterStart') state.tasks.push({ type: 'turnStart' });
  if (phase === 'battle' || phase === 'land') state.tasks.push({ type: 'endTurn' });
  return runNpcChoices(advance(state));
}

export function GameSandbox({ draft, initial, close, onFault }: { draft: Definition; initial: GameState; close: () => void; onFault?: (sourceId: string, blockId?: string) => void }) {
  const catalog = initial.catalog;
  const maps = Object.values(catalog.maps);
  const [scene, setScene] = useState(initial);
  const [actor, setActor] = useState('sandbox-0');
  const [selected, setSelected] = useState('sandbox-0');
  const initialOpponent = (state: GameState) => draft.kind === 'character' && draft.role !== 'player'
    ? state.npcs.find(npc => npc.characterId === draft.id)!.id : 'sandbox-1';
  const [opponent, setOpponent] = useState(() => initialOpponent(initial));
  const [phase, setPhase] = useState<Phase>(() => {
    if (draft.kind === 'map') return 'chapterStart';
    if (draft.kind === 'character') return draft.role === 'player' ? 'turnStart' : 'battle';
    if ((draft.kind === 'reserve' || draft.kind === 'global')) return 'turnStart';
    return draft.kind === 'card' && draft.cardType === 'battle' ? 'battle' : 'standby';
  });
  const [state, setState] = useState(() => startScene(scene, actor, phase, opponent));
  const [error, setError] = useState('');
  const [sceneEpoch, setSceneEpoch] = useState(0);
  const [addCard, setAddCard] = useState(draft.kind === 'card' ? draft.id : Object.keys(catalog.cards)[0]);
  // FB-096 追加（dev 2026-11-23 18:27：「功能正常，但太占页面位置，将两者均改为可折叠展开的样式」）：
  // 这两堆默认收起，标题那一行看得见张数就够了；往里放一张卡时自己展开，免得点了「放进卡组顶」看不到动静。
  const [openPiles, setOpenPiles] = useState<{ deck: boolean; discard: boolean }>({ deck: false, discard: false });
  const player = scene.players.find(p => p.id === selected)!;
  const map = catalog.maps[scene.mapId];
  // DEV-246：viewer 跟随等待中的选择（pending.actor），没得选时回退到当前行动者——战斗里防守方被问
  // 时视角要切到防守方，那份战斗卡选项（含「不使用卡片」）才渲染得出来（FB-082 那条 e2e 钉的就是它）。
  const viewer = state.players.find(p => p.id === state.pending?.actor)?.id ?? state.players[state.turn].id;

  function changeBoard(mapId: string, seats: number) {
    const next = initialScene(catalog, draft, mapId, seats);
    setScene(next);
    setActor(next.players[0].id);
    setSelected(next.players[0].id);
    setOpponent(initialOpponent(next));
  }

  function updatePlayer(update: (player: Player, draft: GameState) => void) {
    setScene(previous => {
      const draft = structuredClone(previous);
      update(draft.players.find(p => p.id === selected)!, draft);
      return draft;
    });
  }

  /**
   * FB-096（dev 2026-11-23 14:02：「现在沙盒只能操作玩家有关的内容，对于一部份效果的测试没有帮助。
   * 希望添加编辑卡组和弃牌堆内容的功能」）。两堆都是**全局**状态（`s.deck` / `s.discard`，不按席位各一份），
   * 所以单独一份改堆的入口，跟 updatePlayer 一样先把整份场景克隆一遍再改。
   * 谁是「堆顶」按引擎的读法定：抽牌从 `deck[0]` 拿（helpers.ts 的 drawCards 用 shift），
   * 弃牌堆顶在**数组末尾**（graphConvenience.ts 的 discardTop 从尾部倒着取），
   * 因此两堆一律按「堆顶排在最上面」显示，界面里的上移／下移就是往堆顶／堆底挪一格，写回时再把弃牌堆翻回去。
   */
  function editPile(zone: 'deck' | 'discard', update: (shown: CardInstance[], draft: GameState) => CardInstance[]) {
    setScene(previous => {
      const draft = structuredClone(previous);
      const shown = update(zone === 'deck' ? [...draft.deck] : [...draft.discard].reverse(), draft);
      // 256 是对局里那张共用安全上限（drawCards 与手牌都用它），沙盒不在这里放宽。
      const capped = shown.slice(0, 256);
      if (zone === 'deck') draft.deck = capped; else draft.discard = capped.reverse();
      return draft;
    });
  }
  const pileShown = (zone: 'deck' | 'discard') => (zone === 'deck' ? [...scene.deck] : [...scene.discard].reverse());
  /** 把这一张在堆里挪一格（position 是显示位，不是数组下标）。越界就不动。 */
  function moveInPile(zone: 'deck' | 'discard', from: number, to: number) {
    editPile(zone, shown => {
      if (to < 0 || to >= shown.length) return shown;
      const next = [...shown];
      const [card] = next.splice(from, 1);
      next.splice(to, 0, card);
      return next;
    });
  }
  /** 把这一张从堆里挪给「检查的玩家」那一席的手牌（手牌满了就不动，不让它凭空消失）。 */
  function handFromPile(zone: 'deck' | 'discard', position: number) {
    editPile(zone, (shown, draft) => {
      const card = shown[position];
      const seat = draft.players.find(player => player.id === selected)!;
      if (!card || seat.hand.length >= 256) return shown;
      const next = [...shown];
      next.splice(position, 1);
      seat.hand.push(card);
      return next;
    });
  }
  /** 一张卡放进堆顶／堆底（用的是上面那个「添加手牌」旁边选中的卡片）。 */
  function cardIntoPile(zone: 'deck' | 'discard', atTop: boolean) {
    // 放进去的那一张就在这一堆的第一行／最后一行，收起着等于没反馈，所以顺手把这一堆展开。
    setOpenPiles(current => ({ ...current, [zone]: true }));
    editPile(zone, (shown, draft) => {
      const card: CardInstance = { uid: uid(draft, 'sandbox-card'), definitionId: addCard, generated: true };
      return atTop ? [card, ...shown] : [...shown, card];
    });
  }

  function applyScene() {
    try { setState(startScene(scene, actor, phase, opponent)); setSceneEpoch(value => value + 1); setError(''); }
    catch (issue) { setError((issue as Error).message); }
  }

  function choose(value: string, values?: string[]) {
    const pending = state.pending;
    if (!pending) return;
    try {
      setState(runNpcChoices(applyCommand(state, pending.actor, { id: crypto.randomUUID(), choiceId: pending.id, value, ...(values ? { values } : {}) })));
      setError('');
    } catch (issue) { setError((issue as Error).message); }
  }

  return <section className="card-sandbox">
    <header className="sandbox-header"><h1>{t('workshop.jsxp.2', { p0: tp(draft.name) })}</h1><button className="button secondary" onClick={close}>{t('workshop.jsx.24')}</button></header>
    <details className="panel sandbox-setup" open>
      <summary>{t('workshop.jsx.25')}</summary>
      <p>{t('workshop.jsx.26')}</p>
      <div className="sandbox-fields">
        <WorkPickerField label={t('workshop.value_2.4')} mode="single" entries={maps.map(item => ({ definition: item }))} catalog={catalog} value={scene.mapId || null} onChange={ids => {
          const next = ids[0] ? catalog.maps[ids[0]] : undefined;
          if (next) changeBoard(next.id, Number(Object.keys(next.spawns)[0]));
        }} />
        <label>{t('workshop.jsx.27')}<select value={scene.players.length} onChange={event => changeBoard(scene.mapId, Number(event.target.value))}>
          {Object.keys(map.spawns).map(count => <option key={count} value={count}>{t('workshop.jsxp.3', { p0: tp(count) })}</option>)}
        </select></label>
        <label>{t('workshop.jsx.28')}<input type="number" min={0} max={4294967295} value={scene.rng} onChange={event => setScene({ ...scene, rng: Number(event.target.value) >>> 0 })} /></label>
        <label>{t('workshop.jsx.29')}<input type="number" min={1} max={10000} value={scene.chapter} onChange={event => setScene({ ...scene, chapter: Math.max(1, Math.min(10000, Math.trunc(Number(event.target.value)))) })} /></label>
        <label>{t('workshop.jsx.30')}<select value={phase} onChange={event => setPhase(event.target.value as Phase)}>
          <option value="chapterStart">{t('workshop.jsx.31')}</option><option value="turnStart">{t('workshop.jsx.32')}</option><option value="standby">{t('workshop.jsx.33')}</option><option value="battle">{t('workshop.jsx.34')}</option><option value="land">{t('workshop.jsx.35')}</option>
        </select></label>
        <label>{t('workshop.jsx.36')}<select value={actor} onChange={event => setActor(event.target.value)}>{scene.players.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        {phase === 'battle' && <label>{t('workshop.jsx.37')}<select value={opponent} onChange={event => setOpponent(event.target.value)}>
          {scene.players.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          {scene.npcs.map(npc => <option key={npc.id} value={npc.id}>{catalog.characters[npc.characterId].name}</option>)}
        </select></label>}
        <label>{t('workshop.jsx.38')}<select value={selected} onChange={event => setSelected(event.target.value)}>{scene.players.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <label>{t('workshop.jsx.39')}<select value={player.position} onChange={event => updatePlayer(p => { p.position = event.target.value; })}>
          {map.panels.map(panel => <option key={panel.id} value={panel.id}>{panel.id} · {PANEL_LABELS[panel.type]}</option>)}
        </select></label>
        <WorkPickerField label={t('workshop.value_1.5')} mode="single" entries={Object.values(catalog.characters).filter(character => character.role === 'player').map(character => ({ definition: character }))} catalog={catalog} value={player.characterId || null} onChange={ids => updatePlayer((p, draft) => {
          p.characterId = ids[0] ?? '';
          p.hp = Math.min(asNumber(p.hp), Number(stat(draft, p.id, 'maxHp')));
          p.recovery = stat(draft, p.id, 'rec');
        })} />
        {(['hp', 'stars', 'wins', 'level'] as const).map(key => {
          const max = key === 'level' ? 5 : 1_000_000;
          const min = key === 'level' ? 1 : 0;
          return <label key={key}>{{ hp: 'HP', stars: t('workshop.s231'), wins: t('workshop.s232'), level: t('workshop.s233') }[key]}<input type="number" min={min} max={max} value={isInfinite(player[key]) ? '' : displayValue(player[key])} placeholder={isInfinite(player[key]) ? displayValue(player[key]) : undefined} onChange={event => updatePlayer(p => {
            p[key] = Math.max(min, Math.min(max, Math.trunc(Number(event.target.value))));
            if (key === 'hp') p.ko = p.hp === 0;
          })} /></label>;
        })}
      </div>
      <div className="inline-actions sandbox-hand">
        <WorkPickerField label={t('workshop.jsx.40')} mode="single" entries={Object.values(catalog.cards).map(item => ({ definition: item }))} catalog={catalog} value={addCard || null} onChange={ids => setAddCard(ids[0] ?? '')} />
        <button className="button secondary" disabled={player.hand.length >= 256} onClick={() => updatePlayer((p, draft) => p.hand.push({ uid: uid(draft, 'sandbox-card'), definitionId: addCard, generated: true }))}>{t('workshop.jsx.41')}</button>
      </div>
      <ul className="sandbox-hand-list">{player.hand.map(item => <li key={item.uid}>{catalog.cards[item.definitionId]?.name ?? item.definitionId} <button className="text-button" onClick={() => updatePlayer(p => { p.hand = p.hand.filter(c => c.uid !== item.uid); })}>{t('workshop.jsx.42')}</button></li>)}</ul>
      {/* FB-096（dev 2026-11-23 14:02）：手牌之外再给卡组与弃牌堆。这两堆以前只能靠真实抽放撞出来，
          而作者要测的正是「获取卡组顶」「获取弃牌堆顶」「按属性筛选对象（牌堆）」这类节点——
          所以两堆都摊开摆在同一栏里，能加、能删、能挪顺序、能直接挪进上面那位的手牌。
          同日 18:27 那条追加（「功能正常，但太占页面位置，将两者均改为可折叠展开的样式」）：两堆各包进一个
          原生 details，默认收起——与等待室「场景事件」那块同一做法（FB-076）。收起时标题那一行仍带着
          「共 N 张」，不用展开也知道这两堆现在多少张；「谁是堆顶」那两句小字提示跟着挪到展开之后，
          这才是它们真正被读到的时刻（正要把卡摆到堆顶的时候）。 */}
      <div className="inline-actions sandbox-pile-add">
        <span>{t('workshop.sandbox.pile_add')}</span>
        <button className="button secondary" disabled={scene.deck.length >= 256} onClick={() => cardIntoPile('deck', true)}>{t('workshop.sandbox.pile_deck_top')}</button>
        <button className="button secondary" disabled={scene.deck.length >= 256} onClick={() => cardIntoPile('deck', false)}>{t('workshop.sandbox.pile_deck_bottom')}</button>
        <button className="button secondary" disabled={scene.discard.length >= 256} onClick={() => cardIntoPile('discard', true)}>{t('workshop.sandbox.pile_discard_top')}</button>
        <button className="button secondary" disabled={scene.discard.length >= 256} onClick={() => cardIntoPile('discard', false)}>{t('workshop.sandbox.pile_discard_bottom')}</button>
      </div>
      <div className="sandbox-pile-columns">
        {(['deck', 'discard'] as const).map(zone => {
          const shown = pileShown(zone);
          return <details className="sandbox-pile" key={zone} open={openPiles[zone]} onToggle={event => setOpenPiles(current => ({ ...current, [zone]: (event.currentTarget as HTMLDetailsElement).open }))}>
            <summary>{t(zone === 'deck' ? 'workshop.sandbox.pile_deck' : 'workshop.sandbox.pile_discard')}<small>{t('workshop.sandbox.pile_count', { n: shown.length })}</small><HelpTip text={t(zone === 'deck' ? 'workshop.sandbox.pile_deck_hint' : 'workshop.sandbox.pile_discard_hint')} /></summary>
            {!shown.length && <p className="sandbox-pile-empty">{t('workshop.sandbox.pile_empty')}</p>}
            <ul className="sandbox-hand-list">{shown.map((item, position) => <li key={item.uid}>
              {catalog.cards[item.definitionId]?.name ?? item.definitionId}{' '}
              <button className="text-button" disabled={position === 0} onClick={() => moveInPile(zone, position, position - 1)}>{t('workshop.sandbox.pile_up')}</button>{' '}
              <button className="text-button" disabled={position === shown.length - 1} onClick={() => moveInPile(zone, position, position + 1)}>{t('workshop.sandbox.pile_down')}</button>{' '}
              <button className="text-button" onClick={() => handFromPile(zone, position)}>{t('workshop.sandbox.pile_to_hand')}</button>{' '}
              <button className="text-button" onClick={() => editPile(zone, list => list.filter((_, index) => index !== position))}>{t('workshop.jsx.42')}</button>
            </li>)}</ul>
          </details>;
        })}
      </div>
      <div className="inline-actions">
        <button className="button primary" onClick={applyScene}>{t('workshop.jsx.43')}</button>
        <button className="button secondary" onClick={() => setScene(structuredClone(state))}>{t('workshop.jsx.44')}</button>
      </div>
      {error && <p role="alert">{error}</p>}
    </details>
    {state.ended && <p role="status">{t('workshop.jsx.45')}</p>}
    <Game key={sceneEpoch} game={getPlayerView(state, viewer)} connected sendChoice={choose} onDisconnect={close} onInspectFault={onFault ? (sourceId, blockId) => onFault(sourceId, blockId) : (_, blockId) => setError(t('workshopx.9302', { p0: blockId ?? t('workshop.s152') }))} sandbox />
  </section>;
}

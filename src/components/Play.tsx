import { writeClipboard } from '../client/platform';
import { RegionSelection } from './RegionSelection';
import { RegionPreview } from './RegionPreview';
import { RegionOverlay } from './RegionOverlay';
import { regionPreviews } from '../shared/regionPreview';
import { SoundControls } from './SoundControls';
import { useGameSounds } from './useGameSounds';
import { GameMusic, MusicSwitch } from './MusicPanel';
import { asNumber, displayValue } from '../shared/effectValues';
import { t, tp } from '../shared/text';
import { HelpTip, helpText } from './HelpTip';
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, CheckCheck, ChevronDown, ChevronRight, ChevronUp, Circle, Copy, Dice5, Download, Eye, Flag, Heart, LogOut, Maximize2, Minimize2, Radio, Sparkles, Star, Swords, Timer, Trash2, Upload, UserMinus, Users, Wand2, Wifi, WifiOff } from 'lucide-react';
import type { ChatMessage, ContentPack, CardType, Definition, PendingChoice, PlayerView } from '../shared/types';
import { definitions, toCatalog } from '../shared/sample';
import { activeDefsFor } from '../shared/active';
import { unavailableCardIds, fieldEvents } from '../shared/content';
// FB-076（真人 2026-11-13 22:13）：等待室那块「对局设置」的默认值、边界与「场地事件照地图」那份算法。
// FB-089（真人 2026-11-23 10:43）：同一块里再添「卡组数量」；FB-091（同时 10:51）：再添「游戏节奏」。
import { DECK_SIZE_OPTIONS, START_HAND_LIMIT, START_STARS_LIMIT, TEMPO_OPTIONS, matchDeckSize, matchSettingsFieldEvents, matchStarterAllowed, matchTempo, roomMatchSettings, tempoNormaGoals, type MatchSettings, type MatchTempo } from '../shared/matchSettings';
// FB-088（真人 2026-11-23 10:41）：卡组预设——进房间一键把本局构筑填好，20 张那一档挑两份预设拼。
import { deckPresetCardState, deckPresetIssueCounts, deckPresetLimitOf, deckPresetShortfall, loadDeckPresets } from '../shared/deckPresets';
import { CARD_LABELS, DURATION_LABELS, FIELD_LABELS, PANEL_LABELS, SEAT_COLORS } from '../shared/labels';
// FB-109（真人 2026-11-25 01:21）：卡组那一排的小竖条与卡面同一份色相表（Hyper 一律橙）。
import { CardArt } from './CardArt';
// DEV-215（真人 2026-12-17）：构筑行信息行行首的类型字章（与卡面、选择窗口同一份图标表）。
import { CardTypeIcon } from './CardTypeIcon';
// DEV-216（真人 2026-12-17）：构筑行卡名那一行的标签（与卡面标签同一颗胶囊，横排顶右边）。
import { CardTags } from './CardTags';
import { cardCostText, isDynamicCostCard } from '../shared/cardCost';
import { CardText } from './CardText';
// DEV-251（真人 2026-12-27）：构筑行卡文之后的紧凑主动效果显示（带框的效果名）。
import { ActiveNameChips } from './ActiveFaceBlock';
import { cardAnnotationParts } from '../shared/cardAnnotations';
import { authoredReserveLinks } from '../shared/reserveLinks';
import { PANEL_ARROW_TEXT, PANEL_COLORS, PANEL_MOVE_ARROW, PANEL_STROKES, PANEL_SYMBOLS, PANEL_TYPE_ORDER } from '../shared/panelVisuals';
import { bannersOnPanel } from '../shared/bannerStatus';
// FB-080 收尾（真人 2026-11-14 02:14）：格子明细里那份「这格上的标记」清单。
import { tileMarkerDetails } from '../shared/tileMarkers';
// FB-120（真人 2026-11-30，DEV-136）：玩家面板里那条 GIFT／储备条目左边的小徽，
// 与棋盘上那颗大徽读同一份内容解析（不会出现这边有图、那边没图）。
import { displayChipContent, withDisplayOwnerImage } from '../shared/displayEffects';
import { recoveryTarget } from '../engine/game';
import { findReserve } from '../engine/reserves';
import { CREATE_AFTER_RELOAD, socketAddress, type LocalConfig, type useRoom } from '../client/useRoom';
import { clearHostRooms, formatSavedAt, hostRoomTokens, savedHostRooms, type SavedHostRoom } from '../client/storage';
import { BUILD_ID, CHOICE_SKIP_VALUE, PROTOCOL_VERSION, RULE_VERSION } from '../shared/types';
import { Board } from './Board';
// FB-047：等待室里的按作品分享（参与者提交、房主两种落点、房主从房间挑作品进工坊）。
import { RoomProposalSection, RoomWorksSection } from './RoomSharing';
// DEV-188：等待室「你的角色」与「地图」两颗原生下拉换成通用作品选择窗口的触发按钮。
import { WorkPickerField } from './WorkPicker';
import { MatchLog } from './MatchLog';
import { GameChat } from './GameChat';
import { GameActions } from './GameActions';
import { GameHand } from './GameHand';
import { CardChoice } from './CardChoice';
import { CharacterCard } from './CharacterCard';
import { ContentDetails, inspectDefinition, inspectPanel, type Inspection } from './ContentDetails';
// FB-138（真人 2026-12-14）：随从明细弹窗（角色卡面＋实例生命 / 四属性 / 状态＋配置摘要）。
import { FollowerDetails } from './FollowerDetails';
import { useInspectPress } from './useInspectPress';
import { WebInvite } from './WebInvite';
import { RelayPanel } from './RelayPanel';
import { RELAY_CODE, relaySocket } from '../shared/relay';
import { useSynchronizedPresentation } from './useSynchronizedPresentation';
import { BannerStack, GamePresentation } from './GamePresentation';
import './game-presentation.css';
import './game-stage.css';
import './game-fullscreen.css';
import type { PresentationPace } from '../client/presentationPace';

// FB-079（真人 2026-11-13 22:17：「将目前的『关闭动画』的开关改为『游戏节奏』（无/快/慢）」）：
// 三档的名字与悬停说明。存的键、倍数与旧「减少动画」偏好的迁移都在 client/presentationPace.ts 那一份里。
const PACE_LABELS: Record<PresentationPace, string> = { none: t('room.ui.pace_none'), fast: t('room.ui.pace_fast'), slow: t('room.ui.pace_slow') };
const PACE_HINTS: Record<PresentationPace, string> = {
  none: t('room.ui.pace_hint_none'), fast: t('room.ui.pace_hint_fast'), slow: t('room.ui.pace_hint_slow'),
};
// FB-076：等待室「对局设置」里那组场地事件的候选＝游戏支持的全部 18 项（不按这张地图带的项截断，
// 房主可以勾上地图没带的项让它这一局也发动；也可以一个都不勾＝这局没有场地事件）。
const FIELD_EVENT_OPTIONS = fieldEvents;

/** 效果范围叠加层该按谁的座位色上色（真人 2026-11-25 拍的口径：跟发动者）。
 *  演出中的 cue 自带 actor，这里不管 cue（调用点直接读它）；这条只处理演出结束后常驻的 `areaDisplay`——
 *  它自己没有主人字段，于是回看事件表里最近那条 area 演出。`areaDisplay` 只在本次效果期间挂着
 *  （`engine/effects.ts` 设、效果结束清），所以那条演出必然还在。炸弹爆炸那几圈的 actor 是空串
 *  （场地事件没有主人，`engine/fields.ts`），返回 undefined 让叠加层回落到默认蓝，不跟席位色混。 */
function areaDisplayOwner(view: PlayerView): string | undefined {
  for (let i = view.events.length - 1; i >= 0; i--) {
    const presentation = view.events[i].presentation;
    if (presentation?.type === 'area')
      return presentation.actor || undefined;
  }
  return undefined;
}

/**
 * FB-120（真人 2026-11-30，DEV-136）：玩家面板里那条 GIFT／储备条目左边的那枚小徽。
 * 作品**没配**「持有期间的展示」就整枚不渲染（「配了才有」那条拍板），配了才跟着条目走：
 * 内容只有「作品图像」与「作者那行文本」两种（工坊里是单选，不许混），文本档这边不裁字，
 * 宽度交给 CSS 的 max-width。小徽是**纯装饰**：不参与判定、不进读屏（`aria-hidden`），
 * 点开明细那条按钮的行为一字未改，也没有新增点击层级。
 */
function DisplayChip({ definition }: { definition: Definition | undefined }) {
  // FB-137（DEV-192）：全局效果的小徽随「场地特效」替换一并消失——它那一节已经从工坊撤掉，
  // 棋盘上的表现改由整张地图的场地图层承担（存量全局作品那条 display 数据不迁移，只是不再读）。
  if (!definition || definition.kind === 'global') return null;
  const chip = displayChipContent(definition);
  if (!chip) return null;
  return <span className="status-effect-chip" aria-hidden="true">{chip.image ? <img src={chip.image} alt="" /> : chip.text ?? chip.glyph}</span>;
}
interface Props { network: ReturnType<typeof useRoom>; config?: LocalConfig; library?: ContentPack; savePack?: (pack: ContentPack) => Promise<void>; notify: (message: string) => void; onInspectFault?: (sourceId:string, blockId?:string)=>void; guest?: { inviteCode: string } }
export function Play({ network, config, library, savePack, notify, onInspectFault, guest }: Props) {
  const { room, playerId, send } = network;
  const [inspection, setInspection] = useState<Inspection>();
  const [dismissedGame, setDismissedGame] = useState<string>();
  const pressRow = useInspectPress<HTMLDivElement>();
  const [name, setName] = useState(localStorage.getItem('forge-name') ?? t('room.ui.text_16'));
  const [address, setAddress] = useState(localStorage.getItem('forge-address') ?? ''); const [code, setCode] = useState(guest?.inviteCode ?? ''); const [busy, setBusy] = useState(false);
  const [publicMode, setPublicMode] = useState(false);
  const [publicCode, setPublicCode] = useState('');
  const [resumeId, setResumeId] = useState<string>();
  const [hostRooms, setHostRooms] = useState<SavedHostRoom[]>([]);
  // FB-088（真人 2026-11-23 10:41）：卡组预设存在**这台浏览器**的站点数据里（它不是作品、不进服务端也不进房间
  // 内容），换一间房重读一次。这两份 state 与下面那条 effect 必须排在 `Play` 里那几个提前 return 之前——
  // 挪到等待室那段之后就会撞上「Rendered more hooks than during the previous render」（React #310）。
  const [deckPresets, setDeckPresets] = useState(() => loadDeckPresets());
  const [presetPicks, setPresetPicks] = useState<string[]>([]);
  const [deckSearch, setDeckSearch] = useState('');
  const [deckType, setDeckType] = useState<CardType | ''>('');
  useEffect(() => { setDeckSearch(''); setDeckType(''); }, [room?.id]);
  useEffect(() => { setDeckPresets(loadDeckPresets()); setPresetPicks([]); }, [room?.id]);
  const me = room?.seats.find(s => s.id === playerId);
  const localUrl = config ? socketAddress(`ws://127.0.0.1:${config.localPort}`) : '';
  const selectedRoom = hostRooms.find(saved => saved.id === resumeId) ?? hostRooms[0];
  const guestScreen = guest && (room?.game && !room.game.ended ? 'game' : room ? 'lobby' : 'join');
  useEffect(() => { localStorage.setItem('forge-name', name); }, [name]);
  useEffect(() => { if (guestScreen) window.scrollTo(0, 0); }, [guestScreen]);
  // 已保存房间只在本机未进房时列出；进入/离开房间、连接失败（凭证失效会抹掉记录）时重新读取。
  useEffect(() => { setHostRooms(config && !room ? savedHostRooms(localUrl) : []); }, [config, room, localUrl, network.connected]);
  async function openHostRoom(resumeToken?: string, afterReload = false) {
    if (!config) { notify(t('room.ui.value_1.4')); return; } setBusy(true);
    try {
      const configResponse = await fetch('/api/config', { cache: 'no-store' });
      if (!configResponse.ok) throw new Error(t('room.ui.value_2.4'));
      const current: LocalConfig = await configResponse.json();
      if (current.build !== BUILD_ID || current.protocol !== PROTOCOL_VERSION || current.rules !== RULE_VERSION) {
        if (afterReload) throw new Error(t('room.ui.value_3.4'));
        sessionStorage.setItem(CREATE_AFTER_RELOAD, resumeToken ?? '1');
        const url = new URL(window.location.href);
        url.searchParams.set('build', current.build);
        window.location.replace(url);
        return;
      }
      const response = await fetch('/api/host', { method: 'POST', headers: { 'X-Forge-Key': current.hostKey } });
      if (!response.ok) throw new Error((await response.json()).error);
      const action = resumeToken ? undefined : { type: 'create' as const, name: t('roomx.5241', { p0: name }) };
      network.connect(`ws://127.0.0.1:${current.localPort}`, name, action, current, resumeToken);
    } catch (error) { notify(error instanceof Error ? error.message : t('room.ui.value_4.4')); } finally { setBusy(false); }
  }
  useEffect(() => {
    const retry = sessionStorage.getItem(CREATE_AFTER_RELOAD);
    if (!config || !retry) return;
    sessionStorage.removeItem(CREATE_AFTER_RELOAD);
    void openHostRoom(retry === '1' ? undefined : retry, true);
  }, [config]);
  function join(watchMode = false) {
    try {
      if (!guest) localStorage.setItem('forge-address', address);
      network.connect(guest ? location.origin : address, name, watchMode ? { type: 'watch', roomId: code } : { type: 'join', roomId: code });
    } catch (error) { notify(error instanceof Error ? error.message : t('room.ui.value_5.4')); }
  }
  function joinPublic(watchMode = false) {
    try {
      if (!config?.relayUrl || !RELAY_CODE.test(publicCode)) throw new Error(t('relay.unavailable'));
      network.connect(relaySocket(config.relayUrl, 'client', publicCode), name,
        watchMode ? { type: 'watch', roomId: publicCode } : { type: 'join', roomId: publicCode });
    } catch (error) { notify(error instanceof Error ? error.message : t('relay.failed')); }
  }
  async function copyRoomCode(roomId: string) {
    try { await writeClipboard(roomId); notify(t('room.ui.value_6.3')); }
    catch { notify(roomId); }
  }
  // 清空「已保存房间」：先让服务端按席位凭证删除对应房间，再抹掉本机记录，避免旧房间只增不减。
  async function clearSavedRooms() {
    if (!config) { notify(t('room.ui.value_1.4')); return; }
    if (!confirm(t('roomx.5242', { p0: hostRooms.length }))) return;
    setBusy(true);
    try {
      const tokens = hostRoomTokens(localUrl);
      const response = await fetch('/api/rooms', { method: 'DELETE', headers: { 'X-Forge-Key': config.hostKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ tokens }) });
      if (!response.ok) throw new Error((await response.json()).error);
      clearHostRooms(localUrl);
      setHostRooms([]); setResumeId(undefined);
      notify(t('room.ui.value_8.3'));
    } catch (error) { notify(error instanceof Error ? error.message : t('room.ui.value_9.3')); } finally { setBusy(false); }
  }
  if (room?.game && (!room.game.ended || dismissedGame !== room.game.id)) return <Game key={room.game.id} onPresentation={network.reportPresentation} onFinish={() => setDismissedGame(room.game!.id)} game={room.game} sendChoice={(value, values) => {
    const pending = room.game?.pending;
    if (!pending) return;
    const id = crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
    send({ type: 'command', command: { id, choiceId: pending.id, value, ...(values ? { values } : {}) } });
  }} connected={network.connected} onDisconnect={network.disconnect} onInspectFault={onInspectFault} notify={notify} spectator={!!room.spectator && !!room.game && !room.game.ended} turnTimer={room.turnTimer} pendingTimer={room.pendingTimer} chat={room.chat} onChat={text => send({ type: 'chat', text })} />;
  if (!room && guest) return <div className="page-inner play-page"><form className="connect-form panel" onSubmit={event => { event.preventDefault(); join(); }}>
    <h1>{t('room.ui.text_0.2')}</h1>
    <label>{t('room.ui.text_1.2')}<input value={name} maxLength={24} onChange={event => setName(event.target.value)} required /></label>
    <label>{t('room.ui.text_2')}<input value={code} maxLength={6} autoCapitalize="characters" spellCheck={false} onChange={event => setCode(event.target.value.toUpperCase())} required /></label>
    <button className="button primary wide" disabled={!/^[A-F0-9]{6}$/.test(code) || !name.trim()}>{t('room.ui.text_0.2')}</button>
    <button type="button" className="button secondary wide" disabled={!/^[A-F0-9]{6}$/.test(code) || !name.trim()} onClick={() => join(true)}><Eye size={16} />{t('room.ui.jsx.26')}</button>
    <p className="subtle">{t('room.ui.text_3')}</p>
    {network.status !== t('room.ui.value_10.3') && <p className="connection-message" aria-live="polite">{network.status}</p>}
  </form></div>;
  if (!room) return <div className="page-inner play-page"><h1>{t('room.ui.text_4')}</h1><div className="connect-layout"><div className="connect-form panel"><h2>{t('room.ui.text_5')}</h2><label>{t('room.ui.text_1.2')}<input value={name} maxLength={24} onChange={e => setName(e.target.value)} placeholder={t('room.placeholder')} /></label><div className="connect-divider" /><h3>{t('room.ui.text_7')}</h3><p>{t('room.ui.text_8')}</p><button className="button primary wide" disabled={busy || !config || !name.trim()} onClick={() => void openHostRoom()}><Radio size={17} />{t('room.ui.text_7')}<ArrowRight size={17} /></button>
    {selectedRoom && <>
      <div className="connect-divider" />
      <label>{t('room.ui.text_9')}<select value={selectedRoom.id} onChange={event => setResumeId(event.target.value)}>
        {hostRooms.map(saved => <option key={saved.id} value={saved.id}>{saved.id ? `${saved.name} · ${saved.id}` : saved.name}</option>)}
      </select></label>
      <small className="subtle saved-room-time">{t('room.ui.saved_at', { p0: formatSavedAt(selectedRoom.savedAt) })}</small>
      <button className="button secondary wide" disabled={busy || !name.trim()} onClick={() => void openHostRoom(selectedRoom.token)}>{t('room.ui.jsx.27')}</button>
      <button className="text-button clear-rooms" disabled={busy} onClick={() => void clearSavedRooms()}><Trash2 size={13} />{t('room.ui.jsxp.11', { p0: tp(hostRooms.length) })}</button>
    </>}
    <div className="connect-divider" /><h3>{t('room.ui.text_0.2')}</h3>
    <div role="group" aria-label={t('room.ui.text_0.2')}>
      <button className="button secondary" aria-pressed={!publicMode} onClick={() => setPublicMode(false)}>{t('relay.lan')}</button>
      <button className="button secondary" aria-pressed={publicMode} onClick={() => setPublicMode(true)}>{t('relay.public')}</button>
    </div>
    {publicMode ? <>
      {!config?.relayUrl && <p className="subtle">{t('relay.unconfigured')}</p>}
      <label>{t('relay.code')}<input value={publicCode} onChange={e => setPublicCode(e.target.value.toUpperCase().replace(/[^A-F0-9]/g, '').slice(0, 16))} maxLength={16} spellCheck={false} /></label>
      <button className="button secondary wide" disabled={!config?.relayUrl || !RELAY_CODE.test(publicCode) || !name.trim()} onClick={() => joinPublic()}><Users size={17} />{t('room.ui.text_0.2')}<ArrowRight size={17} /></button>
      <button className="button secondary wide" disabled={!config?.relayUrl || !RELAY_CODE.test(publicCode) || !name.trim()} onClick={() => joinPublic(true)}><Eye size={16} />{t('room.ui.jsx.28')}<ArrowRight size={17} /></button>
    </> : <>
      <label>{t('room.ui.text_11')}<input value={address} onChange={e => setAddress(e.target.value)} placeholder={t('room.placeholder.2')} /></label>
      <label>{t('room.ui.text_2')}<input value={code} onChange={e => setCode(e.target.value.toUpperCase())} placeholder={t('room.placeholder.3')} maxLength={6} /></label>
      <button className="button secondary wide" disabled={!address || !code || !name.trim()} onClick={() => join()}><Users size={17} />{t('room.ui.text_0.2')}<ArrowRight size={17} /></button>
      <button className="button secondary wide" disabled={!address || !code || !name.trim()} onClick={() => join(true)}><Eye size={16} />{t('room.ui.jsx.28')}<ArrowRight size={17} /></button>
    </>}
    {network.status !== t('room.ui.value_10.3') && <p className="connection-message">{network.status}</p>}</div></div></div>;
  const isHost = !guest && playerId === room.hostId; const catalog = room.catalog;
  const unavailableCards = room.unavailableCards ?? [];
  // FB-076（真人 2026-11-13 22:13）：这块「对局设置」只摊控件——夹边界、认不出退回默认、开局后锁死
  // 都在服务端与 shared/matchSettings.ts。改一项就发一条 matchSettings，服务端 normalize 完再广播回来，
  // 所以界面不需要自己存草稿态，也不会出现「房主改了但别人还看着旧值」。
  const settings = roomMatchSettings(room.settings);
  const pickedEvents = matchSettingsFieldEvents(room.settings, catalog.maps[room.mapId]?.events ?? []);
  // 场地事件那块现在默认折起来（见下面这块面板的注释），所以折叠行自己写明「照地图」还是「已覆盖」、
  // 这一局到底发动几项——不展开也得看得见结论。判据与「与地图一致」那颗按钮的 disabled 同一份。
  const eventOverridden = room.settings?.fieldEvents != null;
  const sendSettings = (patch: Partial<MatchSettings>) => send({ type: 'matchSettings', settings: { ...settings, ...patch } });
  // FB-089（真人 2026-11-23 10:43）：这一局每位玩家往公共牌堆投几张普通卡片（10 张还是 20 张）。
  // 构筑那几处「凑满了没有」的判据一律读这一份，不再写死 10——房主中途改档位，别人那边当场跟着变。
  const deckSize = matchDeckSize(room.settings);
  // DEV-205（真人 2026-12-15）：起步槽的「这一局能不能投」与候选清单。判据与服务端 validateStarter 同源：
  // 房里勾了「起步卡」且本局可用的作品才进候选；房主关掉「允许使用起步卡」或开局手卡 0 张时整格禁用
  // （服务端同刻清掉席位上那张并退回「没准备」）。
  const starterAllowed = matchStarterAllowed(room.settings);
  const starterCards = Object.values(catalog.cards).filter(card => card.starter && !unavailableCards.includes(card.id));
  // FB-091（同时 10:51）：本局节奏。等待室只摊控件，真正的影响在 `shared/matchSettings.ts` 那几条 tempo* 函数
  // 与引擎的落点上（星星、抽卡、升级跳档、Boss 出现那一档），界面这边只负责「房主能改、别人看得见」。
  const tempo = matchTempo(room.settings);
  // FB-088（同时 10:41）：卡组预设的这两份 state 与那条重读 effect 排在 `Play` 开头（那几个提前 return 之前），
  // 这里只留下从它们算出来的东西——20 张那一档要挑两份预设拼一副，所以牌位有几档就摆几个下拉（只挑一份就是 10 / 20）。
  const presetSlots = Math.max(1, Math.round(deckSize / 10));
  const chosenPresets = presetPicks.slice(0, presetSlots).map(id => deckPresets.find(preset => preset.id === id)).filter((preset): preset is NonNullable<typeof preset> => !!preset);
  // 真人 2026-11-23 12:23：参加者本机攒的预设引用了**这间房里还没有**的作品时要提醒「作品未上传」。
  // 房间目录里查不到＝未上传（`deckPresetCardState` 判 missing）；房里有但这局用不了是另一回事（blocked），
  // 两种分开报，因为前者要的是「请房主把这件作品上传到房间」、后者只是这张本局不能作为构筑卡。
  // 名字优先取房间目录，取不到再取这台电脑的作品库（房里没有也能叫出名字），再取不到就用 ID。
  const presetWorkName = (cardId: string) => catalog.cards[cardId]?.name ?? library?.definitions.find(definition => definition.id === cardId)?.name ?? cardId;
  // 张数按「几张卡」算（跟下拉那一行的标法一致），名字按「几件作品」列（同一件重复写几次没必要）。
  const pickedMissingCards = chosenPresets.flatMap(preset => preset.cards.filter(cardId => deckPresetCardState(catalog, cardId, unavailableCards) === 'missing'));
  const pickedMissing = [...new Set(pickedMissingCards)];
  const applyDeckPresetPicks = () => {
    if (!chosenPresets.length) return;
    // FB-089 那句「减到合规数量之后，清空卡组并只投入正规的数量」：两份预设里某张合计超出携带上限、
    // 或这张本局用不了（缺作品 / 脚本失效 / Hyper），那几张直接少投，凑不满也不自动补，当场写给他看。
    const { applied, dropped, unfilled } = deckPresetShortfall(chosenPresets, {
      size: deckSize,
      maxCopiesOf: id => deckPresetLimitOf(catalog, id, unavailableCards),
      stateOf: id => deckPresetCardState(catalog, id, unavailableCards),
    });
    update({ deck: applied });
    const parts = [t('room.ui.deck_presets_applied', { p0: tp(chosenPresets.length), p1: tp(applied.length), p2: tp(deckSize) })];
    // 三种少投原因分开报：「作品未上传」是这位参加者本机有、房里没有（要房主上传）；「这局用不了」是房里有
    // 但被禁用／是 Hyper／作者把携带上限写成 0；「超出携带上限」才是他 10:43 那条「减到合规数量」的少投。
    // 前两种合成一句（列名字＋合计张数），最后一种按每张各一句，因为各自的张数不同。
    const missing = dropped.filter(drop => drop.reason === 'missing');
    const blocked = dropped.filter(drop => drop.reason === 'blocked');
    if (missing.length) parts.push(t('room.ui.deck_presets_missing', { p0: tp(missing.map(drop => `「${presetWorkName(drop.id)}」`).join(t('room.ui.deck_presets_separator_list'))), p1: tp(missing.reduce((sum, drop) => sum + drop.count, 0)) }));
    if (blocked.length) parts.push(t('room.ui.deck_presets_blocked', { p0: tp(blocked.map(drop => `「${presetWorkName(drop.id)}」`).join(t('room.ui.deck_presets_separator_list'))), p1: tp(blocked.reduce((sum, drop) => sum + drop.count, 0)) }));
    for (const drop of dropped) if (drop.reason === 'limit') parts.push(t('room.ui.deck_presets_dropped', { p0: tp(presetWorkName(drop.id)), p1: tp(drop.count) }));
    if (unfilled) parts.push(t('room.ui.deck_presets_unfilled', { p0: tp(unfilled) }));
    notify(parts.join(t('room.ui.deck_presets_separator')));
  };
  // FB-047：房主不再有「提交自己的工坊」这个入口（他的库本来就是房间内容的来源）；
  // 参与者改挑着提交，房主的两种落点（加入本局 / 加入自己工坊）都在 RoomSharing 面板里。
  // DEV-205：configure 顺带把起步槽那一张带上。这里不能用 `??`——挑「（不投入）」发的就是
  // `starter: undefined`（＝清掉），`??` 会把它兜回原值；按「patch 里有没有这一键」判才分得开
  // 「这次没动起步槽」与「这次要清掉它」。
  const update = (patch: Partial<NonNullable<typeof me>>) => { if (me) send({ type: 'configure', characterId: patch.characterId ?? me.characterId, deck: patch.deck ?? me.deck, starter: Object.hasOwn(patch, 'starter') ? patch.starter : me.starter, ready: patch.ready ?? false }); };
  const character = me && catalog.characters[me.characterId];
  const changeCard = (id: string, amount: number) => {
    if (!me) return; const deck = [...me.deck]; const index = deck.indexOf(id);
    if (amount < 0 && index >= 0) deck.splice(index, 1);
    if (amount > 0 && deck.length < deckSize && deck.filter(c => c === id).length < catalog.cards[id].maxCopies) deck.push(id);
    update({ deck });
  };
  // FB-090（真人 2026-11-23 10:47）：构筑这份候选剔掉「投入量 0」的卡片。那些卡只能靠效果进手
  // （例如某些礼物卡、陷阱卡，作者在工坊把「卡组携带上限」写成 0 就是这个意思），留在列表里只会
  // 出现「点 ＋ 点不动」的死控件。判据与 `validateDeck`、`defaultDeck` 完全同源：0 ＝ 不能正常编入卡组。
  // DEV-205：起步卡不进普通构筑池（它占独立起步槽，单独一行挑，见下面那块「起步卡」）。
  const deckPool = Object.values(catalog.cards).filter(card => !card.hyper && !card.starter && card.maxCopies > 0 && !unavailableCards.includes(card.id));
  const query = deckSearch.trim().toLocaleLowerCase();
  const visibleDeckPool = deckPool.filter(card => (!deckType || card.cardType === deckType) &&
    (!query || `${card.name} ${authoredReserveLinks(cardAnnotationParts(card.description).map(part => typeof part === 'string' ? part : `${part.label} ${part.note}`).join('')).map(part => typeof part === 'string' ? part : part.label).join('')}`.toLocaleLowerCase().includes(query)));
  // FB-139（真人 2026-12-14 20:51：「目前构筑卡组只能从列表中选取，卡片多了会很混乱，推荐添加一个新显示区域
  // 用于显示目前已经携带的卡片，且在里面可以调整携带数量」）：「已携带一览」放在「携带卡组」标题下方、
  // 预设与候选列表之上——只列已经在卡组里的卡，按 deck 数组的首次出现序（＝加入的先后）排；
  // −/＋ 与候选行同一条 changeCard（携带上限与牌位判据一字不差），点行照旧长按／右键开明细。
  // 这块常驻（空时一行灰字），且不按访客屏蔽——访客那边照旧逐张构筑，只是多了一眼能看到自己带了什么。
  const pickedRows = (() => {
    const deck = me?.deck ?? [];
    const order: string[] = [];
    for (const id of deck) if (!order.includes(id)) order.push(id);
    return order.map(id => ({ card: catalog.cards[id], count: deck.filter(cardId => cardId === id).length })).filter(row => !!row.card);
  })();
  return <div className="page-inner lobby-page"><div className="lobby-heading"><div><h1>{room.name}</h1></div><button className="button secondary" onClick={network.disconnect}><LogOut size={16} />{t('room.ui.jsx.29')}</button></div>
    {room.game?.ended && <div className="winner-banner"><Flag size={24} /><span><strong>{t('room.ui.bodytail', { p0: room.game.players.find(p => p.id === room.game!.winner)?.name })}</strong></span></div>}
    {room.game?.ended && <MatchLog events={room.game.events} catalog={room.game.catalog} open={false} onInspectFault={onInspectFault} onInspectCard={id => { const card = room.game?.catalog.cards[id]; if (card) setInspection(inspectDefinition(card)); }} />}
    <div className="room-info-strip"><span className="live-dot" /><strong>{t('room.ui.jsxp.12', { p0: tp(room.id) })}</strong><button className="icon-button" aria-label={t('room.arialabel')} onClick={() => void copyRoomCode(room.id)}><Copy size={15} /></button><span className="strip-separator" /><span>{t('room.ui.bodytail.2', { p0: room.seats.length })}</span>{!room.running && <span>{t('room.ui.bodytail.6', { p0: Math.max(0, 4 - room.seats.length) })}</span>}{room.spectators?.length ? <><span className="strip-separator" /><span className="spectator-chip"><Eye size={13} />{t('room.ui.bodytail.7', { p0: room.spectators.length })}</span></> : null}{room.spectator ? <span className="spectator-flag">{t('room.ui.text_13')}</span> : null}{room.turnTimer ? <span className="timer-chip"><Timer size={13} />{t('room.ui.jsxp.13', { p0: tp(room.turnTimer) })}</span> : null}<span className="room-connection"><Wifi size={15} />{network.status}</span></div>
    <div className="lobby-grid"><section className="panel lobby-setup"><div className="section-heading"><h2>{t('room.ui.text_14')}</h2></div><WorkPickerField label={t('room.ui.text_15')} mode="single" entries={Object.values(catalog.characters).filter(c => c.role === 'player').map(c => ({ definition: c }))} catalog={catalog} value={me?.characterId || null} onChange={ids => update({ characterId: ids[0] ?? '' })} />
      {/* FB-139 追记（真人 2026-12-14 21:5x：「让这一部分更紧凑，或者是安排到『你的角色』部分的右侧那片空白区域。
          在只有缩略图＋卡名的前提下，水平方向不用占那么大空间」）：「已携带一览」从「携带卡组」标题下方
          搬到这里——角色卡右侧那片空白正好用上，一行只有缩略图＋卡名＋数量＋−/＋、整体收紧一档；
          面板窄到放不下时整块折到角色卡下面（flex-wrap，不写媒体查询）。 */}
      <div className="lobby-character-row">
        {character && <button className="character-card-button" onClick={() => setInspection(inspectDefinition(character))}><CharacterCard character={character} showRuby showTags actives={activeDefsFor(catalog, character)} onInspectActive={definition => setInspection(inspectDefinition(definition))} /></button>}
        <div className="deck-picked">
          <div className="deck-picked-heading"><span>{t('lobby.deck_picked')}</span></div>
          {pickedRows.length === 0
            ? <p className="subtle deck-picked-empty">{t('lobby.deck_picked_empty')}</p>
            : <div className="deck-picked-list">{pickedRows.map(({ card, count }) => <div key={card.id} className="deck-picked-row" tabIndex={0} {...pressRow(() => setInspection(inspectDefinition(card)))}><CardArt item={card} /><div className="deck-card-copy"><strong>{card.name}</strong></div><button className="step-button" disabled={!count} onPointerDown={event => event.stopPropagation()} onClick={() => changeCard(card.id, -1)} aria-label={t('roomx.5271', { p0: card.name })}>−</button><span className="deck-picked-count" title={t('lobby.deck_limit', { count: card.maxCopies })}>{count}<small>/{card.maxCopies}</small></span><button className="step-button" disabled={count >= card.maxCopies || (me?.deck.length ?? 0) >= deckSize} onPointerDown={event => event.stopPropagation()} onClick={() => changeCard(card.id, 1)} aria-label={t('roomx.5272', { p0: card.name })}>+</button></div>)}</div>}
        </div>
      </div>
      {unavailableCards.length > 0 && <p className="subtle">{t('room.ui.jsxp.14', { p0: tp(unavailableCards.map(id => catalog.cards[id]?.name ?? id).join("、")) })}</p>}
      {/* DEV-205（真人 2026-12-15）：起步卡槽——与卡组相独立的单独位置（每副只能投 1 张，
          不管卡组规定 10 还是 20 张）。开局必进对应玩家的起手手牌、占 1 个起始手卡位；
          进入弃牌堆时从游戏中移除。房主关掉「允许使用起步卡」或开局手卡数量为 0 时整格禁用。
          挑选走 DEV-188 的通用作品选择窗口（与「你的角色」「地图」同一份）：候选＝房里勾了
          「起步卡」且本局可用的作品，窗口里那颗「清除选择」就是「不投入」。 */}
      <WorkPickerField label={t('lobby.deck_starter')} intro={t('lobby.deck_starter_hint')} mode="single" entries={starterCards.map(card => ({ definition: card }))} catalog={catalog} value={me?.starter ?? null} onChange={ids => update({ starter: ids[0] })} placeholder={t('lobby.deck_starter_none')} allowClear disabled={!starterAllowed} />
      <div className="deck-heading"><h3>{t('room.deck_count_of_ten')}</h3>{me && me.deck.length > 0 && <button type="button" className="text-button" onClick={() => update({ deck: [] })}>{t('room.ui.jsx.30')}</button>}<span className={me?.deck.length === deckSize ? 'good' : ''}>{t('room.ui.jsxp.15', { p0: tp(me?.deck.length ?? 0), p1: tp(deckSize) })}</span></div>
      {/* FB-088（真人 2026-11-23 10:41）：卡组预设一键填入本局构筑，省得每次开局前逐张加减十次。
          10 张那一档挑一份、20 张那一档挑两份（FB-089 的口径：只挑一份就是 10 / 20，两份里撞携带上限的
          那几张「减到合规数量」少投）。预设存在这台浏览器的站点数据里、不是房间内容，所以这里只有「挑＋套用」，
          要攒与改在概览页和内容工坊那两处入口（FB-088 点名要的两处）。
          真人 2026-11-23 12:23 两条：① 「访客不需要准备预设功能」——手机访客页（guest）连攒预设的两处入口都没有，
          这一整块对访客直接不渲染（不是禁用：那块本来只在有预设时才有内容，访客那台浏览器上永远是空的，
          留个空壳只会多一行看不懂的提示）；② 「多人局参加者的预设里包含房间内暂时没有的作品时需要提醒
          “作品未上传”」——预设存的是卡片 ID，参加者本机有、房里没有的那几件在房间目录里查不到
          （`deckPresetCardState` 判成 missing），所以下面每一行预设自己标出「几张作品未上传」，
          挑中之后底下一句写是哪几件（名字优先从这台电脑的作品库取，房里查不到也能叫出名字），
          套用之后还按「未上传／这局用不了／超出携带上限」三种原因分开报（见 applyDeckPresetPicks）。*/}
      {!guest && <details className="deck-preset-pick">
        {/* DEV-194（真人 2026-12-14 22:41：「给『卡组预设』功能增加折叠展开功能」）：这块换成原生
            details、**默认收起**（与场地事件 FB-076、沙盒牌堆 FB-096 同一做法），开合状态不记——每次进房间
            都回到默认态。summary 那一行保留原来的标题行（标题＋问号＋右侧「套用」）；箭头随开合转 90°。
            「套用」在 summary 里面，点它时 preventDefault 掉默认动作，套用不会顺手把这块收回去。 */}
        <summary className="deck-preset-heading"><ChevronRight size={13} /><span>{t('room.ui.deck_presets')}<HelpTip text={t('room.ui.deck_presets_hint', { p0: tp(presetSlots) })} /></span>{deckPresets.length > 0 && <button type="button" className="button secondary deck-preset-apply" disabled={!chosenPresets.length} onClick={event => { event.preventDefault(); applyDeckPresetPicks(); }}><Wand2 size={14} />{t('room.ui.deck_presets_apply')}</button>}</summary>
        {deckPresets.length === 0
          ? <p className="subtle">{t('room.ui.deck_presets_none')}</p>
          : <>
            <div className="deck-preset-slots">{Array.from({ length: presetSlots }, (_, slot) => <label className="deck-preset-slot" key={slot}><span>{t('room.ui.deck_presets_slot', { p0: tp(slot + 1) })}</span><select value={presetPicks[slot] ?? ''} onChange={event => setPresetPicks(current => { const next = [...current]; next[slot] = event.target.value; return next; })}><option value="">{t('room.ui.deck_presets_slot_empty')}</option>{deckPresets.map(preset => { const issues = deckPresetIssueCounts(preset, catalog, unavailableCards); return <option key={preset.id} value={preset.id}>{t('room.ui.deck_presets_option', { p0: tp(preset.name), p1: tp(preset.cards.length) })}{issues.missing > 0 ? t('room.ui.deck_presets_option_missing', { p0: tp(issues.missing) }) : ''}</option>; })}</select></label>)}</div>
            {pickedMissingCards.length > 0 && <p className="subtle deck-preset-warn">{t('room.ui.deck_presets_missing_warn', { p0: tp(pickedMissingCards.length), p1: tp(pickedMissing.map(presetWorkName).join(t('room.ui.deck_presets_separator_list'))) })}</p>}
          </>}
      </details>}
      <div className="deck-filters">
        <input type="search" aria-label={t('lobby.deck_search')} placeholder={t('lobby.deck_search')} value={deckSearch} onChange={event => setDeckSearch(event.target.value)} />
        <div className="deck-type-tabs" role="group" aria-label={t('lobby.deck_type')}>
          <button type="button" aria-pressed={deckType === ''} onClick={() => setDeckType('')}>{t('lobby.deck_all')}</button>
          {(Object.keys(CARD_LABELS) as CardType[]).map(type => <button type="button" key={type} aria-pressed={deckType === type} onClick={() => setDeckType(type)}>{CARD_LABELS[type]}</button>)}
        </div>
      </div>
      <div className="deck-list">{visibleDeckPool.length === 0 && <p className="subtle deck-empty" role="status">{t('lobby.deck_empty')}</p>}{visibleDeckPool.map(c => { const count = me?.deck.filter(id => id === c.id).length ?? 0; return <div key={c.id} className="deck-row" tabIndex={0} {...pressRow(() => setInspection(inspectDefinition(c)))}><CardArt item={c} /><div className="deck-card-copy"><span className="deck-card-name-row"><strong>{c.name}</strong><CardTags tags={c.tags} className="deck-card-tags" /></span><small><CardTypeIcon card={c} />{CARD_LABELS[c.cardType]} · LV.{c.level} · {t('lobby.deck_cost')} <span className={isDynamicCostCard(c) ? 'cost-dynamic' : undefined}>{cardCostText(c)}</span></small><p className="deck-card-description"><CardText text={c.description} /></p><ActiveNameChips catalog={catalog} owner={c} /></div><button className="step-button" disabled={!count} onPointerDown={event => event.stopPropagation()} onClick={() => changeCard(c.id, -1)} aria-label={t('roomx.5271', { p0: c.name })}>−</button><span className="deck-card-count" title={t('lobby.deck_limit', { count: c.maxCopies })}>{count}<small>/{c.maxCopies}</small></span><button className="step-button" disabled={count >= c.maxCopies || (me?.deck.length ?? 0) >= deckSize} onPointerDown={event => event.stopPropagation()} onClick={() => changeCard(c.id, 1)} aria-label={t('roomx.5272', { p0: c.name })}>+</button></div>; })}</div><button className={`button wide ${me?.ready ? 'ready-button' : 'primary'}`} disabled={me?.deck.length !== deckSize} onClick={() => update({ ready: !me?.ready })}><Check size={18} />{me?.ready ? t('room.ui.s174') : t('room.ui.s175')}</button></section>
      <div className="lobby-side"><section className="panel"><div className="section-heading"><h2>{t('room.ui.text_16')}</h2><Users size={18} /></div><div className="seat-list">{room.seats.map((seat, index) => <div className="seat-row" key={seat.id}><span className="seat-avatar" style={{ background: SEAT_COLORS[index] }}>{index + 1}</span><div><strong>{seat.name}{seat.id === room.hostId && <small>{t('room.ui.text_17')}</small>}{seat.id === playerId && <small>{t('room.ui.text_18')}</small>}</strong><span>{catalog.characters[seat.characterId]?.name}</span></div>{seat.ready ? <CheckCheck size={18} className="good" /> : <Circle size={16} className="muted" />}{!seat.connected && <span className="seat-offline"><WifiOff size={13} />{t('room.ui.jsx.31')}</span>}{isHost && !room.running && seat.id !== room.hostId && <button className="text-button seat-kick" title={t('room.title')} onClick={() => send({ type: 'kick', playerId: seat.id })}><UserMinus size={13} />{t('room.ui.jsx.32')}</button>}</div>)}{Array.from({ length: Math.max(0, 4 - room.seats.length) }, (_, i) => <div className="seat-row cpu-seat" key={i}><span className="seat-avatar">{room.seats.length + i + 1}</span><div><strong>{t('room.ui.text_19')}</strong><span>{t('room.ui.text_20')}</span></div></div>)}</div>
        {room.spectators?.length ? <div className="spectator-strip"><Eye size={13} /><span>{t('room.ui.jsxp.17', { p0: tp(room.spectators.length), p1: tp(room.spectators.map(s => s.name).join('、')) })}</span>{isHost && room.spectators.map(s => <button className="text-button" key={s.id} title={t('roomx.5273', { p0: s.name })} onClick={() => send({ type: 'kick', playerId: s.id })}><UserMinus size={12} />{t('room.ui.jsx.32')}</button>)}</div> : null}
        {!isHost && room.turnTimer ? <p className="subtle">{t('room.ui.jsxp.18', { p0: tp(room.turnTimer) })}</p> : null}</section>
      <section className="panel lobby-map"><div className="section-heading"><h2>{t('room.ui.text_23')}</h2><span className="subtle">{isHost ? t('room.ui.s176') : t('room.ui.s177')}</span></div><WorkPickerField hideLabel label={t('room.ui.text_23')} mode="single" entries={Object.values(catalog.maps).map(m => ({ definition: m }))} catalog={catalog} value={room.mapId || null} onChange={ids => { if (ids[0]) send({ type: 'map', mapId: ids[0] }); }} disabled={!isHost} /></section>
      {/* FB-076（真人 2026-11-13 22:13：「新增一个用于设置的模块或弹窗，将这个设置移进去并新增以下的设置：
          开局星星数量、开局手卡数量、场景事件」）：等待室新开一块「对局设置」，原来散在席位面板里的
          「思考限时」搬进来，加上三项。只有房主能改（别人看到的是 disabled 的同一组，与选地图那块一样），
          开局之后服务端直接锁死（改的话报「本局已经开始，对局设置请在下一局修改」），所以这里只在等待室出现。
          场地事件那组默认照着这张地图带的项勾，房主可以改；「与地图一致」把覆盖清掉（发 null）。
          真人 2026-11-20 20:43 两条：①「房间设置的部分非常凌乱，将其中的样式统一」——这四项原来是一套 flex 行里
          混着三种排版（允许音乐是复选框与文字并排、思考限时标题在左、两个数字框标题在上），又各自压了字号与
          宽度，加上全局 `label+label{margin-top:18px}` 只打在相邻的 label 上，一行里就高低不齐；现在四项一律
          「标题在上、控件在下」的等宽格子，皮肤（字号、内边距、宽度）全部交回全局那一份 input / select，
          与这块上下的「你的角色」「地图」两处 select 完全同一档，窄屏自动折成一列不必另写媒体查询。
          ②「内容量太多的设置（场景事件）改为可折叠（默认折叠）」——18 格复选网格换成原生 details、默认收起
          （与工坊音乐设置区同一做法），折叠行自己写明这一局发动几项、有没有盖过这张地图。 */}
      {/* DEV-298（真人 2027-01-01）：「地图」挪到这块上方、这块整块改为可收起展开——原生 details、默认收起，
          标题行就是折叠开关（尖头随开合转 90°，长相沿用场地事件／卡组预设那两处 summary）；里面七格控件与
          场地事件折叠一字不动。开合状态不记，每次进房间回到收起。 */}
      <details className="panel lobby-match-settings"><summary><ChevronRight size={13} /><div className="section-heading"><h2>{t('room.ui.match_settings')}<HelpTip text={t('room.ui.settings_hint')} /></h2></div></summary>
        <div className="match-settings-fields">
          <label className="match-field"><span>{t('music.allowed')}</span><input type="checkbox" disabled={!isHost} checked={settings.musicAllowed !== false} onChange={event => sendSettings({ musicAllowed: event.target.checked })} /></label>
          <label className="match-field"><span>{t('room.ui.text_21')}</span><select disabled={!isHost} value={room.turnTimer ?? 0} onChange={e => send({ type: 'timer', seconds: Number(e.target.value) })}><option value="0">{t('room.ui.text_22')}</option>{[15, 30, 45, 60, 90, 120].map(v => <option key={v} value={v}>{t('room.ui.bodytail.3', { p0: v })}</option>)}</select></label>
          <label className="match-field"><span>{t('room.ui.settings_start_stars')}</span><input type="number" disabled={!isHost} min={START_STARS_LIMIT.min} max={START_STARS_LIMIT.max} value={settings.startStars} onChange={event => sendSettings({ startStars: Number(event.target.value) })} /></label>
          <label className="match-field"><span>{t('room.ui.settings_start_hand')}</span><input type="number" disabled={!isHost} min={START_HAND_LIMIT.min} max={START_HAND_LIMIT.max} value={settings.startHand} onChange={event => sendSettings({ startHand: Number(event.target.value) })} /></label>
          {/* DEV-205（真人 2026-12-15）：「允许使用起步卡」——关闭（或开局手卡数量为 0）时
              席位不能投起步卡；服务端同刻清掉已投的那张并退回「没准备」。 */}
          <label className="match-field"><span>{t('room.ui.settings_starter_allowed')}<HelpTip text={t('room.ui.settings_starter_allowed_hint')} /></span><input type="checkbox" disabled={!isHost} checked={settings.starterAllowed !== false} onChange={event => sendSettings({ starterAllowed: event.target.checked })} /></label>
          {/* FB-089（真人 2026-11-23 10:43）：每位玩家投入 10 张还是 20 张。档位只有这两档——他要的就是
              「10 或 20」这个开关形状，不是自由数字；20 那一档还牵动空白 Hyper 的份数，见 blankHyperCount）。
               FB-091（同时 10:51）：本局节奏 正常／高速；真人 2026-12-30 再加一档极速。三条都沿用 FB-087 定下的那一格样式（标题在上、
              控件在下、皮肤交回全局 select），非房主看得到点不动，开局之后与整块一起锁死。*/}
          <label className="match-field"><span>{t('room.ui.settings_deck_size')}<HelpTip text={t('room.ui.settings_deck_size_hint')} /></span><select disabled={!isHost} value={deckSize} onChange={event => sendSettings({ deckSize: Number(event.target.value) as (typeof DECK_SIZE_OPTIONS)[number] })}>{DECK_SIZE_OPTIONS.map(size => <option key={size} value={size}>{t('room.ui.settings_deck_size_option', { p0: tp(size) })}</option>)}</select></label>
          <label className="match-field"><span>{t('room.ui.settings_tempo')}<HelpTip text={t('room.ui.settings_tempo_hint')} /></span><select disabled={!isHost} value={tempo} onChange={event => sendSettings({ tempo: event.target.value as MatchTempo })}>{TEMPO_OPTIONS.map(option => <option key={option} value={option}>{t(option === 'fast' ? 'room.ui.settings_tempo_fast' : option === 'turbo' ? 'room.ui.settings_tempo_turbo' : 'room.ui.settings_tempo_normal')}</option>)}</select></label>
        </div>
        <details className="match-settings-events">
          <summary><ChevronRight size={13} /><span>{t('room.ui.settings_field_events')}<HelpTip text={t('room.ui.settings_field_events_hint')} /></span><small>{eventOverridden
            ? t('room.ui.settings_events_overridden', { p0: tp(pickedEvents.length) })
            : t('room.ui.settings_events_follow_map', { p0: tp(pickedEvents.length) })}</small></summary>
          <div className="field-event-picks">{FIELD_EVENT_OPTIONS.map(event => <label key={event} className="checkbox-label"><input type="checkbox" disabled={!isHost} checked={pickedEvents.includes(event)} onChange={() => sendSettings({ fieldEvents: pickedEvents.includes(event) ? pickedEvents.filter(item => item !== event) : [...pickedEvents, event] })} />{FIELD_LABELS[event]}</label>)}</div>
          <button type="button" className="button secondary" disabled={!isHost || !eventOverridden} onClick={() => sendSettings({ fieldEvents: null })}>{t('room.ui.settings_reset_map')}</button>
        </details>
      </details>
      {isHost && config && <WebInvite roomId={room.id} port={config.roomPort} notify={notify} />}
      {isHost && config && <RelayPanel roomId={room.id} hostKey={config.hostKey} notify={notify} />}
      {/* FB-047：分享拆成两块——提案（参与者提交 / 房主两种落点）与房间作品（房主挑进工坊、下载）。
          只有未开局时可操作；手机访客页（guest）没有作品库，本来也不显示这两块。 */}
      {!guest && library && savePack && <>
        <RoomProposalSection isHost={isHost} selfId={playerId ?? ''} proposals={room.proposals ?? []} roomCatalog={catalog}
          library={library} running={!!room.running} send={send} notify={notify} />
        {isHost && <RoomWorksSection roomCatalog={catalog} library={library} running={!!room.running} send={send} notify={notify} />}
      </>}
      {isHost && <button className="button primary wide start-game" disabled={!room.seats.every(s => s.ready && s.connected)} onClick={() => send({ type: 'start' })}><Dice5 size={20} />{t('room.ui.jsx.33')}<ArrowRight size={18} /></button>}
      </div></div>{inspection && <ContentDetails item={inspection} catalog={catalog} close={() => setInspection(undefined)} />}</div>;
}

// DEV-285：全屏默认档按设备显示效果分类——宽 ≤600px（手机竖屏）、高 ≤500px（手机横屏／矮窗口）
// 或竖屏且宽 ≤840px（平板竖屏）默认精简；平板横屏、桌面与大窗口默认标准。
// 只看分辨率与宽高比例，不看设备类型与输入设备；初值与 change 监听共用这一条，视口变化按设备档重取默认。
const COMPACT_DEFAULT_MEDIA = '(max-width: 600px), (max-height: 500px), (orientation: portrait) and (max-width: 840px)';

export function Game({ game: incoming, sendChoice: submitChoice, connected: online, onDisconnect, onInspectFault, sandbox = false, onFinish, onPresentation, notify, spectator: spectatorSeat = false, turnTimer, pendingTimer, chat, onChat }: { onPresentation?: (game: PlayerView, ready: boolean, watching: boolean) => void; onFinish?: () => void; sandbox?: boolean; game: PlayerView; sendChoice: (value: string, values?: string[]) => void; connected: boolean; onDisconnect: () => void; onInspectFault?: (sourceId:string, blockId?:string)=>void; notify?: (message: string) => void; spectator?: boolean; turnTimer?: number; pendingTimer?: { deadline: number }; /** FB-029：局内文字聊天（沙盒不传即不显示聊天面板）。 */ chat?: ChatMessage[]; onChat?: (text: string) => void }) {
  const [detail, setDetail] = useState<string>();
  const [fullscreenView, setFullscreenView] = useState(false);
  const [settingsCollapsed, setSettingsCollapsed] = useState(false);
  const [compactView, setCompactView] = useState(() => window.matchMedia(COMPACT_DEFAULT_MEDIA).matches);
  const [compactTab, setCompactTab] = useState<'players' | 'hand' | 'log' | 'chat'>('players');
  function toggleFullscreenView() {
    setFullscreenView(previous => !previous);
  }
  useEffect(() => {
    if (!fullscreenView) {
      setSettingsCollapsed(false);
      }
  }, [fullscreenView]);
  useEffect(() => {
    const media = window.matchMedia('(orientation: landscape) and (max-height: 600px)');
    const sync = () => setSettingsCollapsed(media.matches);
    sync();
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, [fullscreenView]);
  useEffect(() => {
    const media = window.matchMedia(COMPACT_DEFAULT_MEDIA);
    const sync = () => setCompactView(media.matches);
    sync();
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, [fullscreenView]);
  useEffect(() => {
    if (fullscreenView) setSettingsCollapsed(true);
  }, [fullscreenView]);
  const playback = useSynchronizedPresentation(incoming, online, sandbox);
  const { game, presentation } = playback;
  const notifyRef = useRef(notify); notifyRef.current = notify;
  useEffect(() => {
    onPresentation?.(incoming, false, true);
    return () => onPresentation?.(incoming, false, false);
  }, [incoming.id, onPresentation]);
  useEffect(() => { onPresentation?.(incoming, playback.ready, !playback.hidden); }, [incoming, playback.ready, playback.hidden, onPresentation]);
  const { cue } = presentation;
  // FB-008：观战席位没有自己的玩家；you 缺失即只读跟随，所有操作入口隐藏。
  const you = game.players.find(p => p.id === game.you);
  const spectator = spectatorSeat || !you;
  const connected = online && playback.ready && !game.ended && !spectator;
  const sendChoice = (value: string, values?: string[]) => { if (connected) submitChoice(value, values); };
  const me = you ?? game.players[game.turn]; const current = game.players[game.turn]; const choice = game.pending;
  // FB-138：随从替战那几条 pending（battleCard / defense）的 actor 是随从实例 ID——随从我就是「我的」。
  const myChoice = !!you && !!choice && (choice.actor === me.id || me.follower?.id === choice.actor);
  // FB-005：真人席位掉线要有显眼提示；CPU 正在替其代打，重连后可继续。
  // 断线状态读实时快照（incoming），不读演出回放视图——弹窗队列可能落后好几秒，
  // 观战端尤其明显：等轮到下一人才刷新会让横幅迟迟不出现。
  const dropped = incoming.players.filter(p => !p.cpu && p.disconnected);
  // 侧栏的「CPU 控制 / 已断线」同样按实时快照显示（演出视图可能滞后几秒）。
  const liveDropped = new Set(dropped.map(p => p.id));
  const liveCpu = new Set(incoming.players.filter(p => p.cpu).map(p => p.id));
  const droppedKey = dropped.map(p => p.id).join(',');
  const lastDropped = useRef(droppedKey);
  useEffect(() => {
    if (!online || game.ended) { lastDropped.current = droppedKey; return; }
    const before = new Set(lastDropped.current ? lastDropped.current.split(',') : []);
    const now = new Set(droppedKey ? droppedKey.split(',') : []);
    for (const id of now) if (!before.has(id)) {
      const p = game.players.find(player => player.id === id);
      if (p) notifyRef.current?.(t('roomx.5243', { p0: p.name }));
    }
    for (const id of before) if (!now.has(id)) {
      const p = game.players.find(player => player.id === id);
      if (p) notifyRef.current?.(t('roomx.5244', { p0: p.name }));
    }
    lastDropped.current = droppedKey;
  }, [droppedKey, online, game.ended]);
  const [cardSelection, setCardSelection] = useState<{ choiceId: string; uid: string }>();
  // 「展示列表」只展示不挑选，棋盘上的玩家／格子点选对它没有意义——一律走普通窗口。
  const effectBoardKind = myChoice && choice.kind === 'effect' && choice.displayOnly !== true && !choice.multi && choice.options.length > 0
    && choice.options.every(option => option.boardTarget && option.boardTarget.kind === choice.options[0].boardTarget?.kind)
    ? choice.options[0].boardTarget?.kind : undefined;
  // FB-025（真人复验第三轮）：「玩家选择」的选项全是卡片时改用卡片专用弹窗——卡片可能在手牌、牌堆顶、
  // 弃牌堆、陷阱甚至别人的区域里，不该要求从手牌栏挑。待机出卡与战斗卡仍是手牌拾取。
  // DEV-274：效果决定的选择一律走这颗弹窗（含非卡片按钮选项），正常视图与全屏都显示标题与说明；
  // 棋盘目标选择仍留在地图与操作坞，避免弹窗挡住棋盘点选。
  const cardChoiceDialog = !!myChoice && choice.kind === 'effect' && choice.options.length > 0 && !effectBoardKind;
  // FB-149：「玩家选择（多选）」／「公开列表（多选）」——pending 带 multi，要选的是一组：统一走卡片弹窗
  //（多选档，选项不是卡片也走按钮档），不再用操作坞右下角那个小窗口；棋盘点选对它也不适用。
  const multiChoice = !!myChoice && choice.kind === 'effect' && !!choice.multi;
  const [expandedBattleChoice, setExpandedBattleChoice] = useState<string>();
  // 关掉弹窗（Esc / 「稍后再选」）记在 dismissed 里；换一条选择或点坞里的「选择卡片」会重新打开。
  const [regionPreviewUid, setRegionPreviewUid] = useState<string>();
  const previewCard = regionPreviewUid && me.hand.find(c=>c.uid===regionPreviewUid);
  const previewWork = previewCard ? game.catalog.cards[previewCard.definitionId] : undefined;
  const [cardChoiceDismissed, setCardChoiceDismissed] = useState<string>();
  // FB-057：「公开列表」——不是选择者的席位（含观战）也弹同一份列表，只是只能看：卡面照常、来源标签照常、
  // 长按 / 右键照常开明细，点卡面不会选中、没有「确认选择」。它用非模态形态，观众正在走自己回合时不被挡住；
  // 选择者提交后 pending 消失，这份窗口自动收起。没指定选择者那次由一条公告级演出驱动（同样全员弹一次）。
  const publicWatcher = online && playback.ready && !!choice && choice.publicView === true && !myChoice && choice.options.length > 0 && cardChoiceDismissed !== choice.id;
  const publicListCue = cue?.presentation?.type === 'publicList' ? cue.presentation : undefined;
  // 演出驱动那份用事件的 seq 当标识：每条公开列表只弹一次，按「知道了」关掉后不会重开。
  const peekDisplayId = publicListCue ? `public-list-${cue!.seq}` : '';
  const peekChoice: PendingChoice | undefined = publicWatcher ? choice
    : publicListCue && cardChoiceDismissed !== peekDisplayId
      ? { id: peekDisplayId, actor: '', kind: 'effect', label: publicListCue.title, description: publicListCue.description, descriptionKind: publicListCue.descriptionKind, options: publicListCue.items }
      : undefined;
  const cardChoiceOpen = (cardChoiceDialog || multiChoice) && connected && cardChoiceDismissed !== choice?.id;
  const cardChoice = myChoice && (choice.kind === 'standby' || choice.kind === 'battleCard');
  const canSelectCard = !!cardChoice;
  const selectedCard = canSelectCard && cardSelection?.choiceId === choice.id
    && choice.options.some(option => option.value === cardSelection.uid)
    // DEV-241：主动效果不在手牌里（它的选项值是 `active:<实例>`），这一道「在手牌里」的守卫
    // 原先把它一并挡下——选中之后确认键一直禁着、根本交不出去。主动效果照选照确认。
    && (me.hand.some(card => card.uid === cardSelection.uid) || cardSelection.uid.startsWith('active:')) ? cardSelection.uid : undefined;

  function confirmCard() {
    if (!connected || !selectedCard) return;
    setCardSelection(undefined);
    sendChoice(selectedCard);
  }

  const map = game.catalog.maps[game.mapId];
  // FB-100 第二轮（dev 2026-11-23 23:33：「需要显示的是实际房间设置采用的事件」）：这块「场地事件」清单
  // 以前直接列 `map.events`。本地单机那份目录是引擎状态自带的克隆、上面写着房主的覆盖，所以看着是对的；
  // 联机时浏览器上的 `game.catalog` 是按内容哈希从**房间作品**重建的（`src/client/useRoom.ts`），
  // 那一层没有覆盖，于是清单又变回地图作品自带的那几项。这里与圆盘那块同一份判据现算。
  const listedEvents = matchSettingsFieldEvents(game.settings, map.events);
  // FB-120 第三轮（真人 16:2x）：卡内储备没有自己那张图，侧栏那枚小徽也得跟棋盘那颗一样套主作品的图，
  // 所以这里同样过一层 `withDisplayOwnerImage`（只按视角合成，不写回作品数据）。
  const [focusRequest, setFocusRequest] = useState<{ panel: string; serial: number }>();
  const reserveDefinition = withDisplayOwnerImage(id => findReserve(game.catalog, id), game.catalog);
  const globalReserves = game.reserves?.filter(effect => effect.owner === '__global') ?? [];
  const activeFieldCard = game.field ? game.catalog.cards[game.field.card.definitionId] : undefined;
  const mapEffectCount = (game.field ? 1 : 0) + game.banners.length + globalReserves.length;
  const mapEffects = mapEffectCount > 0 && <details className="panel map-active-effects" aria-label={t('global.active')}><summary>{t('global.active')}<small>{mapEffectCount}</small></summary><div className="map-active-list">
    {/* FB-143：当前生效中的场地置顶显示（全局效果列表最前一行），点名称看明细，没有单格定位按钮。 */}
    {game.field && <div className="map-effect-row" key={game.field.card.uid} data-field-active={game.field.card.uid}><button className="status-effect" onClick={() => { if (activeFieldCard) setInspection(inspectDefinition(activeFieldCard)); }}><DisplayChip definition={activeFieldCard} />{activeFieldCard?.name ?? game.field.card.definitionId}</button></div>}
    {game.banners.map(banner => { const card = game.catalog.cards[banner.card.definitionId]; return <div className="map-effect-row" key={banner.card.uid}><button className="status-effect" onClick={() => { if (card) setInspection(inspectDefinition(card)); }}><DisplayChip definition={card} />{card?.name ?? banner.card.definitionId}</button><button className="map-effect-locate" data-panel-id={banner.panel} title={t('global.locate', { name: card?.name ?? banner.card.definitionId })} aria-label={t('global.locate', { name: card?.name ?? banner.card.definitionId })} onClick={() => setFocusRequest(previous => ({ panel: banner.panel, serial: (previous?.serial ?? 0) + 1 }))}>{t('global.locate_action')} · {game.catalog.maps[game.mapId].panels.find(panel => panel.id === banner.panel)?.label || banner.panel}</button></div>; })}
    {globalReserves.map(effect => { const definition = reserveDefinition(effect.definitionId); return <button key={effect.id} className="status-effect" onClick={() => { if (definition) setInspection(inspectDefinition(definition)); }}><DisplayChip definition={definition} />{definition?.name ?? effect.definitionId} ×{effect.layers} · {effect.remaining === 'permanent' ? t('room.ui.s187') : `${effect.remaining} ${definition ? DURATION_LABELS[definition.unit] : ''}`}</button>; })}
  </div></details>;
  const [inspection, setInspection] = useState<Inspection>();
  // FB-138（真人 2026-12-14）：随从明细弹窗——棋盘徽标与侧栏那一行点开的都是它。
  const [followerDetail, setFollowerDetail] = useState<string>();
  const pressItem = useInspectPress<HTMLButtonElement>();
  const inspectCharacter = (id: string) => {
    const character = game.catalog.characters[id];
    if (character) setInspection(inspectDefinition(character));
  };
  useEffect(() => { setCardSelection(undefined); }, [choice?.id]);
  const battleChoice = !!game.battle && !!choice && ['battleCard', 'defense'].includes(choice.kind);
  // FB-012：一方倒地后到「战斗结束」演出出现之前的空窗，文案说结算而不是等待。
  const battleDecided = !!game.battle && online && !game.ended && [game.battle.attacker, game.battle.defender].some(id => {
    // FB-138：随从替战的那场，参战方是随从实例——同样查得到、同样按生命判。
    const participant = game.players.find(p => p.id === id) ?? game.npcs.find(n => n.id === id) ?? game.players.find(p => p.follower?.id === id)?.follower;
    return !!participant && asNumber(participant.hp) <= 0;
  });
  // FB-009：思考限时倒计时（服务器下发截止时间，本地每秒刷新显示）。
  const [clock, setClock] = useState(() => Date.now());
  useEffect(() => {
    if (!pendingTimer || game.ended) return;
    setClock(Date.now());
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [pendingTimer?.deadline, game.ended]);
  const timerLeft = pendingTimer && !game.ended ? Math.max(0, Math.ceil((pendingTimer.deadline - clock) / 1000)) : undefined;
  useGameSounds({ incoming, game, cue, online, hidden: playback.hidden, waitingForRoll: presentation.waitingForRoll, rolling: presentation.rolling, canAct: connected, timerLeft, deadline: pendingTimer?.deadline });
  // Live choices must never be attached to a queued or outgoing battle scene.
  const battleWindow = presentation.battleWindow ?? (!cue && game.battle ? {
    id: `${game.id}:live`, attacker: game.battle.attacker, defender: game.battle.defender,
  } : undefined);
  const currentBattle = battleWindow && game.battle
    && battleWindow.attacker === game.battle.attacker && battleWindow.defender === game.battle.defender;
  // FB-136：只在已就绪的地图选择期间收起，回答后自动恢复正常战斗窗口与演出。
  const battleVisibility = currentBattle && effectBoardKind && connected ? {
    collapsed: expandedBattleChoice !== choice!.id,
    toggle: () => setExpandedBattleChoice(expandedBattleChoice === choice!.id ? undefined : choice!.id),
  } : undefined;
  const showBattleActions = battleChoice && currentBattle && playback.ready;
  // FB-138：等待文案里那个名字——玩家 / 野怪 / 随从实例都查得到（随从读它角色的名字）。
  const actorName = (id?: string) => {
    if (!id) return 'CPU';
    const seat = game.players.find(p => p.id === id);
    if (seat) return seat.name;
    const npc = game.npcs.find(n => n.id === id);
    if (npc) return game.catalog.characters[npc.characterId]?.name ?? id;
    const owner = game.players.find(p => p.follower?.id === id);
    if (owner?.follower) return game.catalog.characters[owner.follower.characterId]?.name ?? id;
    return 'CPU';
  };
  const actionLabel = game.ended ? t('room.ui.value_11.3') : spectator ? t('room.ui.value_12.2') : !online ? t('room.ui.value_13.3')
    : battleDecided && battleChoice && !playback.ready ? t('room.ui.value_14.3')
    : !playback.ready || (battleChoice && !showBattleActions) ? t('room.ui.value_15.3')
    : myChoice && timerLeft !== undefined ? t('roomx.5245', { p0: choice.label, p1: timerLeft })
    : myChoice ? choice.label : choice?.displayOnly === true
      // 「展示列表」只等那一个人确认——别的席位看到的不是「正在选择」而是「正在确认列表」。
      ? t('room.ui.display_list_waiting', { p0: actorName(choice.actor) })
      : t('roomx.5281', { p0: actorName(choice?.actor) });
  const turnHint = game.ended ? t('room.ui.value_11.3') : spectator ? t('room.ui.value_17.2') : !online ? t('room.ui.value_18.2') : battleDecided ? t('room.ui.value_14.3') : !playback.ready ? t('room.ui.value_15.3')
    : myChoice ? t('room.ui.value_21.2') : t('room.ui.value_22.2');
  // 卡片专用选择（弹窗）与多选（FB-149）时都不在操作坞重复列选项；坞里只留重新打开弹窗的入口。
  // DEV-244：手牌卡与主动效果都排在手牌栏（.hand-cards）里——操作坞（地图右下角那块选择窗口）不再重复列它们；
  // 主动效果作为选项的那一份去掉，仍可在手牌栏里点选、再按确认键。
  // DEV-293（真人 2026-12-31「让地图上选择移动方向时不再弹出普通的选项，只从地图上选」）：分叉口的移动方向与
  // 虫洞传送目的地也归「只从地图上选」——与棋盘目标选择（effectBoardKind）同一条口径：候选格是唯一控件，
  // 操作坞不再重复列同一批按钮，坞里只剩标题行（引擎那句「还有 N 步，选择前进路线」等）与指路提示。
  const boardOnlyChoice = !!myChoice && !!choice && (choice.kind === 'path' || choice.kind === 'warpNode' || !!effectBoardKind);
  const actionOptions = myChoice && !cardChoiceDialog && !multiChoice && !boardOnlyChoice ? choice.options.filter(option => {
    const inHandRow = me.hand.some(card => card.uid === option.value) || option.value.startsWith('active:');
    return !inHandRow || !['standby', 'battleCard', 'discard'].includes(choice.kind);
  }) : [];
  // FB-031：分叉口与虫洞节点都能在棋盘上直接点格子选。候选格由 Board 画成闪动的可点格子，
  // 操作坞里同时补一句提示——棋盘会自动放大跟随棋子（FB-006），候选格有时在视野边上，
  // 只靠格子本身那层描边变化不够显眼。DEV-293 起操作坞不再列按钮，这句提示就是唯一的指路文字
  // （措辞随之去掉「也可以」，见 `room.ui.value_24`／`value_23.2`）。
  const boardChoiceActive = boardOnlyChoice && connected;
  const selectablePanels = boardChoiceActive && effectBoardKind !== 'player' ? choice.options.map(option => option.boardTarget?.id ?? option.value) : [];
  const selectablePlayers = boardChoiceActive && effectBoardKind === 'player' ? choice.options.map(option => option.boardTarget!.id) : [];
  const sendBoardChoice = (id: string) => {
    if (!boardChoiceActive) return;
    const option = choice.options.find(option => effectBoardKind ? option.boardTarget?.id === id : option.value === id);
    if (option) sendChoice(option.value);
  };
  const boardHint = boardChoiceActive
    ? effectBoardKind ? t(effectBoardKind === 'player' ? 'room.ui.pick_player_map' : 'room.ui.pick_panel_map')
    : choice?.kind === 'warpNode' ? t('room.ui.value_23.2') : t('room.ui.value_24')
    : undefined;
  // 效果范围叠加层：演出期间用 cue 里的区域（cue 自带发动者），演出结束到效果结算完之间用常驻的
  // areaDisplay；上色跟发动者的座位色，没有主人（场地事件的炸弹圈）回落到叠加层自己的默认蓝。
  const areaCue = cue?.presentation?.type === 'area' ? cue.presentation : undefined;
  const areaShown = areaCue?.region ?? game.areaDisplay;
  const areaOwner = areaCue ? areaCue.actor || undefined : areaShown ? areaDisplayOwner(game) : undefined;
  const actions = <GameActions label={actionLabel} own={myChoice && !game.ended}
    options={actionOptions} enabled={connected} selectedCard={selectedCard}
    confirmCard={canSelectCard ? confirmCard : undefined}
    // DEV-241：选中主动效果时确认键换措辞（「使用主动效果」），不再沿用卡片的「使用卡片」。
    confirmLabel={selectedCard?.startsWith('active:') ? t('room.ui.confirm_active') : undefined}
    openCardPicker={(cardChoiceDialog || multiChoice) && !cardChoiceOpen ? () => setCardChoiceDismissed(undefined) : undefined}
    openDialogLabel={multiChoice ? t('room.ui.choice_open') : undefined}
    hint={boardHint} sendChoice={sendChoice}
    optional={myChoice && choice?.kind === 'effect' && choice.optional === true}
    displayOnly={myChoice && choice?.kind === 'effect' && choice.displayOnly === true} />;
  const extraHolders = game.players.filter(player => (game.extraTurns?.[player.id] ?? 0) > 0);
  const showExtraTurns = game.extraTurn === true || extraHolders.length > 0;
  const extraTurnBanner = showExtraTurns && (
    <div className="extra-turn-banner" role="status" aria-live="polite">
      <div className="extra-turn-heading"><Sparkles size={18} aria-hidden="true" /><strong>{game.extraTurn ? t('room.ui.extra_turn_active') : t('room.ui.extra_turns')}</strong></div>
      <div className="extra-turn-queue">{game.players.filter(player => (game.extraTurn && player.id === current.id) || (game.extraTurns?.[player.id] ?? 0) > 0).map(player => (
        <span key={player.id} className={`extra-turn-chip ${game.extraTurn && player.id === current.id ? 'active' : ''}`}>
          <i style={{ background: SEAT_COLORS[player.seat] }} />{player.name}
          {game.extraTurn && player.id === current.id && <b>{t('room.ui.extra_turn_now')}</b>}
          {(game.extraTurns?.[player.id] ?? 0) > 0 && <b>{t('room.ui.extra_turn_count', { p0: tp(game.extraTurns?.[player.id] ?? 0) })}</b>}
        </span>
      ))}</div>
    </div>
  );
  return <div aria-busy={!playback.ready} data-compact-tab={fullscreenView && compactView ? compactTab : undefined} className={`game-page ${fullscreenView ? 'fullscreen-view ' : ''}${fullscreenView && compactView ? 'compact-view ' : ''}${fullscreenView && settingsCollapsed ? 'settings-collapsed ' : ''}${game.players.length > 4 ? 'players-over-four ' : ''}${game.extraTurn ? 'extra-turn-active ' : ''}${presentation.reduceMotion ? 'motion-reduced' : 'full-motion'}`}><div className="game-toolbar"><div><span className="live-dot" /><strong>{map.name}</strong><span className="subtle">{t('roomx.5260', { p0: tp(game.chapter) })}</span></div><div className="game-controls">{fullscreenView && <span className="compact-toggle layout-switch" role="group" aria-label={t('room.ui.compact_panel')} data-active={compactView ? 'compact' : 'standard'}>{[true, false].map(compact => <button key={String(compact)} type="button" className="layout-switch-button" aria-pressed={compactView === compact} aria-label={compact ? t('room.ui.compact_short') : t('room.ui.standard_short')} title={compact ? t('room.ui.compact_view') : t('room.ui.standard_view')} onClick={() => setCompactView(compact)}>{compact ? t('room.ui.compact_short') : t('room.ui.standard_short')}</button>)}<span className="layout-switch-thumb" aria-hidden /></span>}{fullscreenView && <button type="button" className="button secondary settings-toggle" aria-expanded={!settingsCollapsed} aria-label={settingsCollapsed ? t('room.ui.settings_expand') : t('room.ui.settings_collapse')} title={settingsCollapsed ? t('room.ui.settings_expand') : t('room.ui.settings_collapse')} onClick={() => setSettingsCollapsed(!settingsCollapsed)}>{settingsCollapsed ? <ChevronDown size={16} /> : <ChevronUp size={16} />}{settingsCollapsed ? t('room.ui.settings_expand') : t('room.ui.settings_collapse')}</button>}<div className="fullscreen-settings"><label className="motion-toggle"><input type="checkbox" role="switch" checked={presentation.autoRoll} onChange={event => presentation.setAutoRoll(event.target.checked)} />{t('room.ui.jsx.34')}</label><MusicSwitch allowed={game.settings?.musicAllowed !== false} /><SoundControls /><span className="pace-group"><small className="pace-caption">{t('room.ui.pace_label')}</small><span className="pace-toggle" role="group" aria-label={t('room.ui.pace_label')}>{(['none', 'fast', 'slow'] as const).map(option => <button key={option} type="button" className="button secondary" aria-pressed={presentation.pace === option} aria-label={`${t('room.ui.pace_label')}：${PACE_LABELS[option]}`} title={PACE_HINTS[option]} onClick={() => presentation.setPace(option)}>{PACE_LABELS[option]}</button>)}</span></span>{presentation.followsSystem && <small className="animation-setting-note">{t('room.ui.pace_note', { p0: PACE_LABELS[presentation.pace] })}</small>}<span className="status-pill">{online ? <Wifi size={13} /> : <WifiOff size={13} />}{sandbox ? t('room.ui.s178') : spectator ? t('room.ui.value_12.2') : online ? t('room.ui.s179') : t('room.ui.value_13.3')}</span></div><button type="button" className="button secondary fullscreen-toggle" aria-pressed={fullscreenView} aria-label={fullscreenView ? t('room.ui.fullscreen_exit') : t('room.ui.fullscreen_view')} title={t('room.ui.fullscreen_hint')} onClick={() => { void toggleFullscreenView(); }}>{fullscreenView ? <Minimize2 size={16} /> : <Maximize2 size={16} />}{fullscreenView ? t('room.ui.fullscreen_exit') : t('room.ui.fullscreen_view')}</button><button className="icon-button" onClick={onDisconnect} title={spectator ? t('room.ui.s180') : sandbox ? t('room.ui.s181') : t('room.ui.s182')}><LogOut size={17} /></button></div></div>{extraTurnBanner}{online && dropped.length > 0 && <div className="offline-banner" role="status"><WifiOff size={14} /><span><strong>{dropped.map(p => p.name).join('、')}</strong>{t('room.ui.jsx.37')}</span></div>}<div className="game-layout">{fullscreenView && compactView && <nav className="compact-tabs" aria-label={t('room.ui.compact_panel')}>{([['players', t('room.ui.compact_tab_players')], ['hand', t('room.ui.compact_tab_hand')], ['log', t('room.ui.compact_tab_log')], ['chat', t('room.ui.compact_tab_chat')]] as const).map(([value, label]) => <button key={value} type="button" className="compact-tab" aria-selected={compactTab === value} aria-pressed={compactTab === value} onClick={() => setCompactTab(value)}>{label}</button>)}</nav>}<section className="board-area"><div className="board-stage"><BannerStack game={game} banners={presentation.banners} /><div className="turn-label"><span className="seat-avatar" style={{ background: SEAT_COLORS[current.seat] }}>{current.seat + 1}</span><div><small>{game.extraTurn ? t('room.ui.extra_turn_active') : t('room.ui.jsx.38')}</small><strong>{current.name}{current.cpu || current.disconnected ? ' · CPU' : ''}</strong><small className="turn-hint" aria-live="polite">{turnHint}</small>{timerLeft !== undefined && <small className={`turn-timer ${timerLeft <= 10 ? 'urgent' : ''}`} aria-live="polite">{t('room.ui.jsxp.19', { p0: tp(timerLeft) })}</small>}</div>{game.bossActive && <span className="boss-alert">{t('room.ui.jsx.39')}</span>}</div><Board focusRequest={focusRequest} autoOverview={!!areaShown || !!effectBoardKind} overlay={areaShown ? <RegionOverlay region={areaShown} panels={map.panels} players={game.players} owner={areaOwner}/> : undefined} cue={cue} floats={[...presentation.banners.map(b => b.event), ...(cue ? [cue] : [])]} flashes={presentation.boardFlashes} cameraFlashes={presentation.cameraFlashes} fxExiting={presentation.exiting} positions={presentation.boardPositions} map={map} game={game} live={incoming} selectablePlayers={selectablePlayers} onSelectPlayer={sendBoardChoice} onInspectFollower={id => setFollowerDetail(id)} selectablePanels={selectablePanels} choiceTag={boardChoiceActive ? (effectBoardKind ? t('room.ui.pick_target') : choice?.kind === 'warpNode' ? t('room.ui.s183') : t('room.ui.s184')) : undefined} onInspect={(panel, type) => setInspection(inspectPanel(map, panel, type, panel.multiplier === 2 || game.activeFieldEvents.includes('miracle'),
          // FB-069（真人 11-13 10:30）：这格上插着哪几张旗帜卡交给格子明细列清单，与棋盘那圈席位色外圈同源
          // （`shared/bannerStatus.ts`）。banner 不是隐藏信息，按席位下发的视图里本来就带着 card / owner / panel。
          // FB-080 收尾（真人 2026-11-14 02:14）：顺手把这格上**所有**标记的清单也给明细，让棋盘上那些图标在
          // 明细里有一行字说明（类型 + 数量 + 能跳到那张卡；没探明的陷阱不揭晓是哪张卡，地雷写埋于第几轮）。
          // 分组与去重都在 `shared/tileMarkers.ts` 的 `tileMarkerDetails()`，这里只把视图里的三份数据喂进去。
          bannersOnPanel(game, panel.id).works, tileMarkerDetails({
            banners: bannersOnPanel(game, panel.id).works.map(work => ({ name: work.name, cardId: work.definition?.id, by: work.by })),
            traps: game.traps.filter(trap => trap.panel === panel.id).map(trap => ({
              cardId: trap.card?.definitionId,
              cardName: trap.card ? game.catalog.cards[trap.card.definitionId]?.name : undefined,
              ownerName: trap.owner,
            })),
            bombs: game.bombs.filter(bomb => bomb.panel === panel.id),
            pickups: game.pickups.filter(pickup => pickup.panel === panel.id).map(pickup => ({
              kind: pickup.kind, cardId: pickup.cardId,
              cardName: pickup.cardId ? game.catalog.cards[pickup.cardId]?.name : undefined,
            })),
          })))} onSelect={panel => { if (selectablePanels.includes(panel)) sendBoardChoice(panel); }} /><GamePresentation battleVisibility={battleVisibility} battleWindow={battleWindow} battleActions={showBattleActions ? actions : undefined} onInspectCharacter={inspectCharacter} game={game} cue={cue} exiting={presentation.exiting} reduced={presentation.reduceMotion} waitingForRoll={presentation.waitingForRoll} rolling={presentation.rolling} onRoll={presentation.roll} onExitComplete={presentation.finishExit} onFinish={onFinish ?? (sandbox ? onDisconnect : undefined)} />
      {!spectator && !battleChoice && !game.ended && <div className="board-action-dock">{actions}</div>}
      {previewWork && <RegionPreview key={regionPreviewUid} work={previewWork} game={game} self={me.id} close={()=>setRegionPreviewUid(undefined)} />}
      {myChoice && connected && choice?.kind === 'area' && choice.area && <RegionSelection key={choice.id} initial={choice.area} game={{...game,players:game.players.map(p=>({...p,...choice.areaPositions?.[p.id]}))}} confirm={sendChoice} owner={choice.actor} />}
      {selectedCard && (()=>{const instance=me.hand.find(c=>c.uid===selectedCard);const work=instance&&game.catalog.cards[instance.definitionId];return work&&regionPreviews(work,game,me.id).length>0?<button className='button secondary region-preview-button' onClick={()=>setRegionPreviewUid(selectedCard)}>{t('region.preview')}</button>:null;})()}
      {!spectator && <GameHand game={game} enabled={connected && (!battleChoice || !!showBattleActions)} selectedCard={selectedCard} compact={fullscreenView && compactView}
        onInspect={card => setInspection(inspectDefinition(card))} onSelect={uid => {
          if (canSelectCard) setCardSelection(selectedCard === uid ? undefined : { choiceId: choice.id, uid });
          else sendChoice(uid);
        }} />}
      <details className="board-legend"><summary>{t('room.ui.text_24')}<HelpTip text={helpText(t('room.ui.legend_move_arrow'), t('room.ui.legend_home_seat'))} /></summary><div>
        {/* FB-072（真人 2026-11-13 21:28 提「优化地图显示」，21:4x 选定「补全 18 类」）：18 种格子类型
            全列出来，一行一种＝色块（填充 ＋ 那一圈同系深色衬环）＋ 图标 ＋ 中文名，按语义分组排
            （获益 → 损失 → 移动 → 传送 → 战斗 → 中性）。改前这里只有六种，另外十二种进不了图例，
            而且那六个色值是这一行里又写一遍的硬码，跟色表各改各的一定漂移——现在与棋盘读同一份。 */}
        {PANEL_TYPE_ORDER.map(type => <span key={type} className="board-legend-tile"><i style={{ background: PANEL_COLORS[type], borderColor: PANEL_STROKES[type] }} />{`${PANEL_SYMBOLS[type]}${PANEL_MOVE_ARROW[type] ? PANEL_ARROW_TEXT : ''} ${PANEL_LABELS[type]}`}</span>)}
        {/* FB-069（真人 11-13 10:30）：旗帜在格子上没有任何文字（外圈只是席位色），图例里补一句怎么看、去哪确认。
            这颗样式圈就是棋盘那圈外圈的缩小版，见 styles.css 的 .legend-banner-ring。 */}
        <span><i className="legend-banner-ring" />{t('room.ui.legend_banner')}</span>
        {/* FB-072：这两句是我自己加的（箭头与「家园格为什么不是类型色」都得有个说法），不要可以去掉。 */}
      </div></details>
    </div></section>
    <aside className="game-sidebar"><div className="player-info"><section className="game-side panel"><h3 className="game-side-title">{t('room.ui.jsxp.20', { p0: tp(game.players.length) })}</h3><div className="player-list">{game.players.map(p => <button key={p.id} {...pressItem(() => inspectCharacter(p.characterId))} title={t('room.title.2')} className={`player-status ${p.id === current.id ? 'current' : ''} ${p.ko ? 'is-ko' : ''} ${cue?.presentation?.actor === p.id ? `status-cue-${cue.presentation.type}` : ''}`} onClick={() => setDetail(detail === p.id ? undefined : p.id)}><div className="player-status-top"><span className="seat-avatar" style={{ background: SEAT_COLORS[p.seat] }}>{p.seat + 1}</span><div><strong>{p.name}{p.id === me.id && <small>{t('room.ui.text_18')}</small>}</strong><span>{p.ko ? t('roomx.5290', { p0: recoveryTarget(p.recovery) }) : liveDropped.has(p.id) ? t('room.ui.s185') : liveCpu.has(p.id) || p.cpu || p.disconnected ? t('room.ui.s186') : game.catalog.characters[p.characterId]?.name}</span></div><span className="level-badge">LV.{p.level}</span></div>{(game.extraTurns?.[p.id] ?? 0) > 0 && <span className="player-extra-turn">{t('room.ui.extra_turn_count', { p0: tp(game.extraTurns?.[p.id] ?? 0) })}</span>}<div className="player-stats"><span><Heart size={13} />{displayValue(p.hp)}/{p.combat?.maxHp ?? (game.catalog.characters[p.characterId]?.hp ?? 0) + p.statuses.filter(s => s.stat === 'maxHp').reduce((n,s) => n+s.amount,0)}</span><span><Star size={13} />{displayValue(p.stars)}</span><span><Swords size={13} />{p.wins}</span><span>▤ {p.handCount}/{p.handKeep}</span><span title={t('room.title.3')}>🎴 {p.cardsPlayed}/{p.cardUses}</span></div><div className="norma-progress"><span style={{ width: `${Math.min(100, (p.norma === 'stars' ? asNumber(p.stars) / tempoNormaGoals(game.settings, p.level).stars : p.wins / tempoNormaGoals(game.settings, p.level).wins) * 100)}%`, background: SEAT_COLORS[p.seat] }} /></div><small className="norma-caption">{t('room.ui.jsxp.21', { p0: tp(p.norma === 'stars' ? t('engine.label.norma_stars', { target: tempoNormaGoals(game.settings, p.level).stars }) : t('engine.label.norma_wins', { target: tempoNormaGoals(game.settings, p.level).wins })) })}</small>{detail === p.id && <div className="status-details">{t('room.ui.jsxp.22', { p0: tp(displayValue(p.combat?.atk ?? game.catalog.characters[p.characterId]?.atk ?? 0)), p1: tp(displayValue(p.combat?.def ?? game.catalog.characters[p.characterId]?.def ?? 0)), p2: tp(displayValue(p.combat?.evd ?? game.catalog.characters[p.characterId]?.evd ?? 0)), p3: tp(displayValue(p.combat?.rec ?? game.catalog.characters[p.characterId]?.rec ?? 0)), p4: tp(p.handKeep) })}<br />家园 {p.home} · 位置 {p.position}{p.gifts.map(gift => { const card = game.catalog.cards[gift.definitionId]; return <button key={gift.definitionId} type="button" className="status-effect" title={t('room.title.gift_detail')} onPointerDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); if (card) setInspection(inspectDefinition(card)); }}><DisplayChip definition={card} />GIFT · {card?.name ?? gift.definitionId}{gift.count > 1 ? ' ×' + gift.count : ''}</button>;})}{/* FB-138：侧栏的随从行——点开与棋盘徽标同一个明细弹窗。 */}{p.follower && !p.follower.removed && (() => { const character = game.catalog.characters[p.follower.characterId]; return <button type="button" className="status-effect" data-follower={p.follower.id} title={t('room.ui.follower_inspect', { name: character?.name ?? p.follower.characterId })} onPointerDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); setFollowerDetail(p.follower!.id); }}>{t('room.ui.follower_row', { name: character?.name ?? p.follower.characterId, hp: displayValue(p.follower.hp), maxHp: String(p.follower.combat?.maxHp ?? character?.hp ?? 0) })}</button>; })()}{game.reserves?.filter(effect => effect.owner === p.id).map(effect => { const definition = reserveDefinition(effect.definitionId); return <button key={effect.id} type="button" className="status-effect" title={t('room.title.reserve_detail', { name: definition?.name ?? effect.definitionId })} onPointerDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); if (definition) setInspection(inspectDefinition(definition)); }}><DisplayChip definition={definition} />{t('room.ui.jsxp.23', { p0: tp(definition?.name ?? effect.definitionId), p1: tp(effect.layers), p2: tp(effect.remaining === 'permanent' ? t('room.ui.s187') : t('room.ui.s188') + effect.remaining + ' ' + (definition ? DURATION_LABELS[definition.unit] : '')) })}</button>; })}{p.statuses.map(s => <p key={s.id}>{t('room.ui.jsxp.24', { p0: tp(s.stat), p1: tp(s.amount >= 0 ? '+' : ''), p2: tp(s.amount), p3: tp(s.remaining), p4: tp(s.unit) })}</p>)}</div>}</button>)}<div className="field-events"><h4>{t('room.ui.jsx.46')}</h4>{listedEvents.map(e => <span key={e} className={game.activeFieldEvents.includes(e) ? 'is-active' : undefined} title={game.activeFieldEvents.includes(e) ? t('room.ui.field_event_active_tip') : t('room.ui.field_event_idle_tip')}>{FIELD_LABELS[e]}</span>)}</div></div></section>{mapEffects}</div>{onChat && <GameChat messages={chat ?? []} me={you?.id} canSend={online} onSend={onChat} open={!fullscreenView || (compactView && compactTab === 'chat')} />}<MatchLog events={playback.logEvents} catalog={game.catalog} open={!fullscreenView || (compactView && compactTab === 'log')} onInspectFault={onInspectFault} onInspectCard={id => { const card = game.catalog.cards[id]; if (card) setInspection(inspectDefinition(card)); }} /></aside></div>
    <GameMusic music={game.music} allowed={(online || sandbox) && game.settings?.musicAllowed !== false} session={`${game.id}:${online}`} />
    {inspection && <ContentDetails item={inspection} catalog={game.catalog} close={() => setInspection(undefined)} />}
    {/* FB-138：随从明细弹窗（棋盘徽标与侧栏那一行点开的都是它）。 */}
    {followerDetail && <FollowerDetails game={game} followerId={followerDetail} close={() => setFollowerDetail(undefined)} />}
    {/* FB-025：「玩家选择」的选项全是卡片时的卡片专用弹窗（卡面 + 长按明细 + 确认选择）；「展示列表」那份只展示不挑选，只留「确认」。
        FB-149：多选（pending 带 multi）也走这份弹窗——切换式点选、个数提示、按 [下限, 上限] 放行「确认选择」，下限 0 另给「不选择」。 */}
    {cardChoiceOpen && choice && <CardChoice choice={choice} cards={game.catalog.cards} catalog={game.catalog} enabled={connected}
      multi={multiChoice ? choice.multi : undefined}
      onInspect={card => setInspection(inspectDefinition(card))}
      onConfirm={values => multiChoice ? sendChoice(CHOICE_SKIP_VALUE, values) : sendChoice(values[0])}
      onSkip={multiChoice
        ? choice.multi!.min === 0 ? () => sendChoice(CHOICE_SKIP_VALUE, []) : undefined
        : choice.optional === true ? () => sendChoice(CHOICE_SKIP_VALUE) : undefined}
      displayOnly={choice.displayOnly === true}
      onClose={() => setCardChoiceDismissed(choice.id)} />}
    {/* FB-057：只能看的那一份（公开列表的观众侧 / 没指定选择者那次全员），非模态、只读。 */}
    {peekChoice && <CardChoice peek choice={peekChoice} cards={game.catalog.cards} catalog={game.catalog} enabled={false}
      watchHint={peekChoice.actor
        ? t('room.ui.hint_public_choice', { name: game.players.find(p => p.id === peekChoice.actor)?.name ?? '' })
        : t('room.ui.hint_public_display')}
      onInspect={card => setInspection(inspectDefinition(card))} onConfirm={() => undefined}
      onClose={() => setCardChoiceDismissed(peekChoice.id)} />}
  </div>;
}

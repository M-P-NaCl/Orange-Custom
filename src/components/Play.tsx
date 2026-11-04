import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, CheckCheck, ChevronRight, Circle, Copy, Dice5, Download, Flag, Heart, LogOut, Radio, Shield, Sparkles, Star, Swords, Upload, Users, Wifi, WifiOff } from 'lucide-react';
import type { ContentPack, PlayerView } from '../shared/types';
import { definitions } from '../shared/sample';
import { CARD_LABELS, FIELD_LABELS, SEAT_COLORS } from '../shared/labels';
import { STAR_GOALS, WIN_GOALS } from '../engine/game';
import { CREATE_AFTER_RELOAD, type LocalConfig, type useRoom } from '../client/useRoom';
import { BUILD_ID, PROTOCOL_VERSION, RULE_VERSION } from '../shared/types';
import { Board } from './Board';
import { CardArt } from './CardArt';
import { ContentDetails, inspectDefinition, inspectPanel, type Inspection } from './ContentDetails';
import { useInspectPress } from './useInspectPress';

interface Props { network: ReturnType<typeof useRoom>; config?: LocalConfig; library: ContentPack; savePack: (pack: ContentPack) => Promise<void>; notify: (message: string) => void; onInspectFault: (sourceId:string, blockId?:string)=>void }
export function Play({ network, config, library, savePack, notify, onInspectFault }: Props) {
  const { room, playerId, send } = network;
  const [inspection, setInspection] = useState<Inspection>();
  const pressRow = useInspectPress<HTMLDivElement>();
  const [name, setName] = useState(localStorage.getItem('forge-name') ?? '玩家');
  const [address, setAddress] = useState(localStorage.getItem('forge-address') ?? ''); const [code, setCode] = useState(''); const [busy, setBusy] = useState(false);
  const me = room?.seats.find(s => s.id === playerId);
  useEffect(() => { localStorage.setItem('forge-name', name); }, [name]);
  async function create(afterReload = false) {
    if (!config) { notify('本机服务尚未准备完成'); return; } setBusy(true);
    try {
      const configResponse = await fetch('/api/config', { cache: 'no-store' });
      if (!configResponse.ok) throw new Error('无法读取本机服务配置');
      const current: LocalConfig = await configResponse.json();
      if (current.build !== BUILD_ID || current.protocol !== PROTOCOL_VERSION || current.rules !== RULE_VERSION) {
        if (afterReload) throw new Error('本机网页和服务来自不同版本，请停止游戏服务，再从同一游戏包重新启动。');
        sessionStorage.setItem(CREATE_AFTER_RELOAD, '1');
        const url = new URL(window.location.href);
        url.searchParams.set('build', current.build);
        window.location.replace(url);
        return;
      }
      const response = await fetch('/api/host', { method: 'POST', headers: { 'X-Forge-Key': current.hostKey } });
      if (!response.ok) throw new Error((await response.json()).error);
      network.connect(`ws://127.0.0.1:${current.localPort}`, name, { type: 'create', name: `${name}的房间` }, current);
    } catch (error) { notify(error instanceof Error ? error.message : '创建失败'); } finally { setBusy(false); }
  }
  useEffect(() => {
    if (!config || !sessionStorage.getItem(CREATE_AFTER_RELOAD)) return;
    sessionStorage.removeItem(CREATE_AFTER_RELOAD);
    void create(true);
  }, [config]);
  function join() { try { localStorage.setItem('forge-address', address); network.connect(address, name, { type: 'join', roomId: code }); } catch (error) { notify(error instanceof Error ? error.message : '地址无效'); } }
  if (room?.game && !room.game.ended) return <Game game={room.game} sendChoice={value => { const pending = room.game?.pending; if (pending) send({ type: 'command', command: { id: crypto.randomUUID(), choiceId: pending.id, value } }); }} connected={network.connected} onDisconnect={network.disconnect} onInspectFault={onInspectFault} />;
  if (!room) return <div className="page-inner play-page"><h1>联机游戏</h1><div className="connect-layout"><div className="connect-form panel"><h2>玩家信息</h2><label>玩家昵称<input value={name} maxLength={24} onChange={e => setName(e.target.value)} placeholder="你的名字" /></label><div className="connect-divider" /><h3>创建房间</h3><p>在这台电脑开启房间，也可以与 CPU 直接开始。</p><button className="button primary wide" disabled={busy || !config || !name.trim()} onClick={() => void create()}><Radio size={17} />创建房间<ArrowRight size={17} /></button><div className="connect-divider" /><h3>加入房间</h3><label>房主地址<input value={address} onChange={e => setAddress(e.target.value)} placeholder="例如 192.168.1.8:24567 或 https://…" /></label><label>房间码<input value={code} onChange={e => setCode(e.target.value.toUpperCase())} placeholder="6 位房间码" maxLength={6} /></label><button className="button secondary wide" disabled={!address || !code || !name.trim()} onClick={join}><Users size={17} />加入房间<ArrowRight size={17} /></button>{network.status !== '尚未连接' && <p className="connection-message">{network.status}</p>}</div></div></div>;
  const isHost = playerId === room.hostId; const catalog = room.catalog;
  const update = (patch: Partial<NonNullable<typeof me>>) => { if (me) send({ type: 'configure', characterId: patch.characterId ?? me.characterId, deck: patch.deck ?? me.deck, ready: patch.ready ?? false }); };
  const changeCard = (id: string, amount: number) => {
    if (!me) return; const deck = [...me.deck]; const index = deck.indexOf(id);
    if (amount < 0 && index >= 0) deck.splice(index, 1);
    if (amount > 0 && deck.length < 10 && deck.filter(c => c === id).length < catalog.cards[id].maxCopies) deck.push(id);
    update({ deck });
  };
  return <div className="page-inner lobby-page"><div className="lobby-heading"><div><h1>{room.name}</h1></div><button className="button secondary" onClick={network.disconnect}><LogOut size={16} />离开房间</button></div>
    {room.game?.ended && <div className="winner-banner"><Flag size={24} /><span><strong>{room.game.players.find(p => p.id === room.game!.winner)?.name} 赢得了上一局！</strong></span></div>}
    <div className="room-info-strip"><span className="live-dot" /><strong>房间码 {room.id}</strong><button className="icon-button" aria-label="复制房间码" onClick={() => navigator.clipboard.writeText(room.id).then(() => notify('房间码已复制')).catch(() => notify(room.id))}><Copy size={15} /></button><span className="strip-separator" /><span>{room.seats.length} / 8 位真人</span><span>{Math.max(0, 4 - room.seats.length)} 位 CPU 将加入</span><span className="room-connection"><Wifi size={15} />{network.status}</span></div>
    <div className="lobby-grid"><section className="panel lobby-setup"><div className="section-heading"><h2>对局配置</h2></div><label>你的角色<select value={me?.characterId ?? ''} onChange={e => update({ characterId: e.target.value })}>{Object.values(catalog.characters).filter(c => c.role === 'player').map(c => <option value={c.id} key={c.id}>{c.name}</option>)}</select></label>{me && <div className="character-summary"><div><span>HP {catalog.characters[me.characterId]?.hp} · ATK {catalog.characters[me.characterId]?.atk} · DEF {catalog.characters[me.characterId]?.def} · EVA {catalog.characters[me.characterId]?.eva}</span></div></div>}
      <div className="deck-heading"><h3>携带卡组</h3><span className={me?.deck.length === 10 ? 'good' : ''}>{me?.deck.length ?? 0} / 10 张</span></div><div className="deck-list">{Object.values(catalog.cards).filter(c => !c.hyper).map(c => { const count = me?.deck.filter(id => id === c.id).length ?? 0; return <div key={c.id} className="deck-row" tabIndex={0} {...pressRow(() => setInspection(inspectDefinition(c)))}><span className={`card-type-dot type-${c.cardType}`} /><div><strong>{c.name}</strong><small>{CARD_LABELS[c.cardType]} · 最多 {c.maxCopies} 张</small></div><button className="step-button" disabled={!count} onPointerDown={event => event.stopPropagation()} onClick={() => changeCard(c.id, -1)} aria-label={`减少${c.name}`}>−</button><span>{count}</span><button className="step-button" disabled={count >= c.maxCopies || (me?.deck.length ?? 0) >= 10} onPointerDown={event => event.stopPropagation()} onClick={() => changeCard(c.id, 1)} aria-label={`增加${c.name}`}>+</button></div>; })}</div><button className={`button wide ${me?.ready ? 'ready-button' : 'primary'}`} disabled={me?.deck.length !== 10} onClick={() => update({ ready: !me?.ready })}><Check size={18} />{me?.ready ? '已准备 · 点击取消' : '我准备好了'}</button></section>
      <div className="lobby-side"><section className="panel"><div className="section-heading"><h2>玩家</h2><Users size={18} /></div><div className="seat-list">{room.seats.map((seat, index) => <div className="seat-row" key={seat.id}><span className="seat-avatar" style={{ background: SEAT_COLORS[index] }}>{index + 1}</span><div><strong>{seat.name}{seat.id === room.hostId && <small>房主</small>}{seat.id === playerId && <small>你</small>}</strong><span>{catalog.characters[seat.characterId]?.name}</span></div>{seat.ready ? <CheckCheck size={18} className="good" /> : <Circle size={16} className="muted" />}{!seat.connected && <WifiOff size={15} />}</div>)}{Array.from({ length: Math.max(0, 4 - room.seats.length) }, (_, i) => <div className="seat-row cpu-seat" key={i}><span className="seat-avatar">{room.seats.length + i + 1}</span><div><strong>CPU 玩家</strong><span>CPU · 开局时加入</span></div></div>)}</div></section>
      <section className="panel lobby-map"><div className="section-heading"><h2>地图</h2><span className="subtle">{isHost ? '由你选择' : '由房主选择'}</span></div><select disabled={!isHost} value={room.mapId} onChange={e => send({ type: 'map', mapId: e.target.value })}>{Object.values(catalog.maps).map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</select></section>
      <section className="panel"><div className="section-heading"><h2>共享作品</h2></div><p className="subtle">提交你的本地作品，房主确认后供全体玩家使用。</p><div className="inline-actions"><button className="button secondary" onClick={() => { send({ type: 'submit', pack: library }); notify('作品已提交，等待房主确认'); }}><Upload size={15} />提交本地工坊</button><button className="button secondary" onClick={() => savePack({ format: 'orange-forge', version: 1, name: '房间作品', definitions: definitions(catalog) }).then(() => notify('已保存到本地工坊')).catch(e => notify(e.message))}><Download size={15} />保存房间作品</button></div>{room.submissions.map(s => <div className="submission" key={s.id}><div><strong>{s.name}</strong><small>{s.author} · {s.count} 项内容</small></div>{isHost ? <><button onClick={() => send({ type: 'approve', submissionId: s.id, accept: true })} className="text-button good">接纳</button><button onClick={() => send({ type: 'approve', submissionId: s.id, accept: false })} className="text-button">拒绝</button></> : <small>待确认</small>}</div>)}</section>
      {isHost && <button className="button primary wide start-game" disabled={!room.seats.every(s => s.ready && s.connected)} onClick={() => send({ type: 'start' })}><Dice5 size={20} />开始对局<ArrowRight size={18} /></button>}
      </div></div>{inspection && <ContentDetails item={inspection} close={() => setInspection(undefined)} />}</div>;
}

export function Game({ game, sendChoice, connected, onDisconnect, onInspectFault, sandbox = false }: { sandbox?: boolean; game: PlayerView; sendChoice: (value: string) => void; connected: boolean; onDisconnect: () => void; onInspectFault: (sourceId:string, blockId?:string)=>void }) {
  const [tab, setTab] = useState<'players' | 'log'>('players'); const [detail, setDetail] = useState<string>();
  const me = game.players.find(p => p.id === game.you)!; const current = game.players[game.turn]; const choice = game.pending; const myChoice = choice?.actor === me.id;
  const map = game.catalog.maps[game.mapId];
  const [inspection, setInspection] = useState<Inspection>();
  const pressItem = useInspectPress<HTMLButtonElement>();
  const inspectCharacter = (id: string) => {
    const character = game.catalog.characters[id];
    if (character) setInspection(inspectDefinition(character));
  };
  function battleParticipant(id: string) {
    const player = game.players.find(unit => unit.id === id);
    const characterId = player?.characterId ?? game.npcs.find(unit => unit.id === id)?.characterId;
    const character = characterId ? game.catalog.characters[characterId] : undefined;
    if (!character) return id;
    const inspect = () => inspectCharacter(character.id);
    return <button type="button" className="battle-participant" title="长按查看角色明细" {...pressItem(inspect)} onClick={inspect}>
      {player?.name ?? character.name}
    </button>;
  }
  return <div className="game-page"><div className="game-toolbar"><div><span className="live-dot" /><strong>{map.name}</strong><span className="subtle">第 {game.chapter} 章</span></div><div><span className="status-pill">{connected ? <Wifi size={13} /> : <WifiOff size={13} />}{sandbox ? '本地测试' : connected ? '实时同步' : '重连中 · CPU 已接管'}</span><button className="icon-button" onClick={onDisconnect} title={sandbox ? '返回编辑' : '离开连接，CPU 接管席位'}><LogOut size={17} /></button></div></div><div className="game-layout"><section className="board-area"><div className="turn-label"><span className="seat-avatar" style={{ background: SEAT_COLORS[current.seat] }}>{current.seat + 1}</span><div><small>当前回合</small><strong>{current.name}{current.cpu || current.disconnected ? ' · CPU' : ''}</strong></div>{game.bossActive && <span className="boss-alert">Boss 出现</span>}</div><Board map={map} game={game} onInspect={(panel, type) => setInspection(inspectPanel(map, panel, type, panel.multiplier === 2 || game.activeFieldEvents.includes('miracle')))} onSelect={panel => { if (myChoice && choice.kind === 'path' && choice.options.some(o => o.value === panel)) sendChoice(panel); }} /><div className="board-legend"><span><i style={{ background: '#f2d993' }} />奖励</span><span><i style={{ background: '#a9c4df' }} />损失</span><span><i style={{ background: '#bcd1b1' }} />抽卡</span><span><i style={{ background: '#dfb0aa' }} />遭遇</span><span><i style={{ background: '#c6b7d4' }} />传送</span><span><i style={{ background: '#eabf8d' }} />家园</span></div>
      {game.battle && <div className="battle-panel"><Swords size={19} /><strong>战斗中</strong><span>{battleParticipant(game.battle.attacker)} <span className="muted">vs</span> {battleParticipant(game.battle.defender)}</span>{game.battle.attackRoll && <b>攻击值 {game.battle.attackRoll}</b>}</div>}
      <div className={`action-panel ${myChoice ? 'your-action' : ''}`}><div><span className="action-indicator">{myChoice ? <Dice5 size={20} /> : <CompassIcon />}</span><div><small>{myChoice ? '你的选择' : '等待旅人'}</small><h3>{myChoice ? choice.label : `${game.players.find(p => p.id === choice?.actor)?.name ?? '工坊伙伴'} 正在选择…`}</h3></div></div><div className="action-options">{myChoice && choice.options.filter(o => !me.hand.some(c => c.uid === o.value) || !['standby','battleCard'].includes(choice.kind)).map((o, i) => <button key={o.value} className={`button ${i === 0 ? 'primary' : 'secondary'}`} disabled={!connected} onClick={() => sendChoice(o.value)}>{o.value === 'move' || o.value === 'roll' ? <Dice5 size={17} /> : null}{o.label}</button>)}</div></div>
    </section><aside className="game-side panel"><div className="tabs"><button className={tab === 'players' ? 'active' : ''} onClick={() => setTab('players')}>旅人 {game.players.length}</button><button className={tab === 'log' ? 'active' : ''} onClick={() => setTab('log')}>旅程记录</button></div>{tab === 'players' ? <div className="player-list">{game.players.map(p => <button key={p.id} {...pressItem(() => inspectCharacter(p.characterId))} title="长按查看角色明细" className={`player-status ${p.id === current.id ? 'current' : ''} ${p.ko ? 'is-ko' : ''}`} onClick={() => setDetail(detail === p.id ? undefined : p.id)}><div className="player-status-top"><span className="seat-avatar" style={{ background: SEAT_COLORS[p.seat] }}>{p.seat + 1}</span><div><strong>{p.name}{p.id === me.id && <small>你</small>}</strong><span>{p.ko ? `倒地 · 恢复目标 ${Math.min(6,p.recovery)}` : p.cpu || p.disconnected ? 'CPU 控制' : game.catalog.characters[p.characterId]?.name}</span></div><span className="level-badge">LV.{p.level}</span></div><div className="player-stats"><span><Heart size={13} />{p.hp}/{game.catalog.characters[p.characterId]?.hp + p.statuses.filter(s => s.stat === 'maxHp').reduce((n,s) => n+s.amount,0)}</span><span><Star size={13} />{p.stars}</span><span><Swords size={13} />{p.wins}</span><span>▤ {p.handCount}</span></div><div className="norma-progress"><span style={{ width: `${Math.min(100, (p.norma === 'stars' ? p.stars / STAR_GOALS[p.level-1] : p.wins / WIN_GOALS[p.level-1]) * 100)}%`, background: SEAT_COLORS[p.seat] }} /></div><small className="norma-caption">下一项 Norma · {p.norma === 'stars' ? `${STAR_GOALS[p.level-1]} 颗星星` : `${WIN_GOALS[p.level-1]} 胜利数`}</small>{detail === p.id && <div className="status-details">ATK {game.catalog.characters[p.characterId]?.atk} · DEF {game.catalog.characters[p.characterId]?.def} · EVA {game.catalog.characters[p.characterId]?.eva}<br />家园 {p.home} · 位置 {p.position}{p.statuses.map(s => <p key={s.id}>{s.stat} {s.amount >= 0 ? '+' : ''}{s.amount} · 剩余 {s.remaining} {s.unit}</p>)}</div>}</button>)}<div className="field-events"><h4>场地事件</h4>{map.events.map(e => <span key={e}>{FIELD_LABELS[e]}</span>)}</div></div> : <div className="event-log">{[...game.events].reverse().map(e => <div className={`log-entry log-${e.kind}`} key={e.seq}><span>CH.{e.chapter}</span><p>{e.text}</p>{e.blockId && <small>积木 {e.blockId}</small>}{e.kind === 'error' && e.sourceId && <button className="text-button" onClick={() => onInspectFault(e.sourceId!, e.blockId)}>在工坊查看出错积木 ↗</button>}</div>)}</div>}</aside></div>
    <section className="hand-section"><div className="hand-heading"><div><span className="seat-avatar" style={{ background: SEAT_COLORS[me.seat] }}>{me.seat + 1}</span><h3>你的手牌 <span>{me.handCount} 张</span></h3></div><span className="subtle">{myChoice && ['standby','battleCard'].includes(choice.kind) ? '点击可用卡片以使用' : '只有你能看到这些卡片'}</span></div><div className="hand-cards">{me.hand.map(item => { const card = game.catalog.cards[item.definitionId] ?? { ...Object.values(game.catalog.cards)[0], id: '__hidden', name: '未知卡片', description: '混乱效果中，卡片暂时不可辨认。', cost: 0, level: 1, scripts: [] }; const usable = myChoice && choice.options.some(o => o.value === item.uid); return <button className={`hand-card ${usable ? 'usable' : ''}`} key={item.uid} aria-disabled={!usable || !connected} title={item.definitionId === '__hidden' ? undefined : '长按查看卡片明细'} {...pressItem(game.catalog.cards[item.definitionId] ? () => setInspection(inspectDefinition(card)) : undefined)} onClick={() => { if (usable && connected) sendChoice(item.uid); }}><CardArt item={card} /><div><span className="small-label">{CARD_LABELS[card.cardType]} · LV.{card.level}<b>✦ {card.cost}</b></span><h3>{card.name}</h3><p>{card.description}</p>{usable && <span className="use-card-label">点击使用 <ArrowRight size={13} /></span>}</div></button>; })}{!me.hand.length && <div className="empty-hand"><Sparkles size={24} /><span>行囊暂时空空的。停在抽卡格，遇见新的可能。</span></div>}</div></section>
    {inspection && <ContentDetails item={inspection} close={() => setInspection(undefined)} />}
  </div>;
}
function CompassIcon() { return <span className="waiting-dots">···</span>; }

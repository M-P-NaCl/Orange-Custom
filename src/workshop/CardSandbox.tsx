import { useState } from 'react';
import { Game } from '../components/Play';
import { advance, applyCommand, cpuCommand, createGame, getPlayerView } from '../engine/game';
import { stat, uid } from '../engine/helpers';
import { defaultDeck, definitions } from '../shared/sample';
import { PANEL_LABELS } from '../shared/labels';
import type { CardDefinition, Catalog, GameState, Player } from '../shared/types';

export function initialScene(catalog: Catalog, card: CardDefinition, mapId: string): GameState {
  const setupCatalog = structuredClone(catalog);
  for (const definition of definitions(setupCatalog)) definition.scripts = [];
  const characterId = Object.values(catalog.characters).find(character => character.role === 'player')!.id;
  const deck = defaultDeck(catalog);
  const players = Array.from({ length: 4 }, (_, index) => ({ id: `sandbox-${index}`, name: `玩家 ${index + 1}`, characterId, deck }));
  const state = createGame(setupCatalog, mapId, players, 42, 'card-sandbox');
  state.catalog = catalog;
  state.players[0].stars = Math.max(20, card.cost);
  state.players[0].level = card.level;
  state.players[0].hp = Math.max(1, state.players[0].hp - 2);
  state.players[0].hand.unshift({ uid: uid(state, 'sandbox-card'), definitionId: card.id, generated: true });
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

type Phase = 'standby' | 'battle' | 'land';
function startScene(scene: GameState, actor: string, phase: Phase, opponent: string): GameState {
  const state = structuredClone(scene);
  const index = state.players.findIndex(player => player.id === actor);
  if (state.players[index].ko) throw new Error('请选择未倒地的行动玩家');
  if (phase === 'battle' && (actor === opponent || state.players.find(player => player.id === opponent)?.ko)) {
    throw new Error('请选择另一名未倒地的玩家作为战斗对手');
  }
  state.turn = index;
  state.pending = undefined;
  state.effect = undefined;
  state.battle = undefined;
  state.ended = false;
  state.winner = undefined;
  state.movement = state.movementSteps = state.chainSteps = 0;
  state.players[index].usedCard = false;
  const entry = phase === 'battle' ? { type: 'beginBattle', player: actor, target: opponent } : { type: phase };
  state.tasks = phase === 'standby' ? [entry] : [entry, { type: 'endTurn' }];
  return runNpcChoices(advance(state));
}

export function CardSandbox({ catalog, card, initial, close }: { catalog: Catalog; card: CardDefinition; initial: GameState; close: () => void }) {
  const maps = Object.values(catalog.maps).filter(map => map.spawns['4']);
  const [scene, setScene] = useState(initial);
  const [actor, setActor] = useState('sandbox-0');
  const [selected, setSelected] = useState('sandbox-0');
  const [opponent, setOpponent] = useState('sandbox-1');
  const [phase, setPhase] = useState<Phase>(card.cardType === 'battle' ? 'battle' : 'standby');
  const [state, setState] = useState(() => startScene(scene, actor, phase, opponent));
  const [error, setError] = useState('');
  const [addCard, setAddCard] = useState(card.id);
  const player = scene.players.find(p => p.id === selected)!;
  const map = catalog.maps[scene.mapId];
  const viewer = state.players.find(p => p.id === state.pending?.actor)?.id ?? state.players[state.turn].id;

  function updatePlayer(update: (player: Player, draft: GameState) => void) {
    setScene(previous => {
      const draft = structuredClone(previous);
      update(draft.players.find(p => p.id === selected)!, draft);
      return draft;
    });
  }

  function applyScene() {
    try { setState(startScene(scene, actor, phase, opponent)); setError(''); }
    catch (issue) { setError((issue as Error).message); }
  }

  function choose(value: string) {
    const pending = state.pending;
    if (!pending) return;
    try {
      setState(runNpcChoices(applyCommand(state, pending.actor, { id: crypto.randomUUID(), choiceId: pending.id, value })));
      setError('');
    } catch (issue) { setError((issue as Error).message); }
  }

  return <section className="card-sandbox">
    <header className="sandbox-header"><h1>对局沙盒 · {card.name}</h1><button className="button secondary" onClick={close}>返回编辑</button></header>
    <details className="panel sandbox-setup" open>
      <summary>局面设置</summary>
      <p>修改后点击「应用局面」。对局自动切换到当前需要选择的玩家。</p>
      <div className="sandbox-fields">
        <label>地图<select value={scene.mapId} onChange={event => setScene(initialScene(catalog, card, event.target.value))}>
          {maps.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
        <label>随机种子<input type="number" min={0} max={4294967295} value={scene.rng} onChange={event => setScene({ ...scene, rng: Number(event.target.value) >>> 0 })} /></label>
        <label>章节<input type="number" min={1} max={10000} value={scene.chapter} onChange={event => setScene({ ...scene, chapter: Math.max(1, Math.min(10000, Math.trunc(Number(event.target.value)))) })} /></label>
        <label>起始阶段<select value={phase} onChange={event => setPhase(event.target.value as Phase)}>
          <option value="standby">待机出卡</option><option value="battle">开始战斗</option><option value="land">结算停格</option>
        </select></label>
        <label>行动玩家<select value={actor} onChange={event => setActor(event.target.value)}>{scene.players.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        {phase === 'battle' && <label>战斗对手<select value={opponent} onChange={event => setOpponent(event.target.value)}>{scene.players.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
        <label>编辑玩家<select value={selected} onChange={event => setSelected(event.target.value)}>{scene.players.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <label>所在格子<select value={player.position} onChange={event => updatePlayer(p => { p.position = event.target.value; })}>
          {map.panels.map(panel => <option key={panel.id} value={panel.id}>{panel.id} · {PANEL_LABELS[panel.type]}</option>)}
        </select></label>
        <label>角色<select value={player.characterId} onChange={event => updatePlayer((p, draft) => {
          p.characterId = event.target.value;
          p.hp = Math.min(p.hp, Number(stat(draft, p.id, 'maxHp')));
          p.recovery = Number(stat(draft, p.id, 'rec'));
        })}>{Object.values(catalog.characters).filter(character => character.role === 'player').map(character => <option key={character.id} value={character.id}>{character.name}</option>)}</select></label>
        {(['hp', 'stars', 'wins', 'level'] as const).map(key => {
          const max = key === 'level' ? 5 : 1_000_000;
          const min = key === 'level' ? 1 : 0;
          return <label key={key}>{{ hp: 'HP', stars: '星星', wins: '胜利数', level: '等级' }[key]}<input type="number" min={min} max={max} value={player[key]} onChange={event => updatePlayer(p => {
            p[key] = Math.max(min, Math.min(max, Math.trunc(Number(event.target.value))));
            if (key === 'hp') p.ko = p.hp === 0;
          })} /></label>;
        })}
      </div>
      <div className="inline-actions sandbox-hand">
        <label>添加手牌<select value={addCard} onChange={event => setAddCard(event.target.value)}>{Object.values(catalog.cards).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <button className="button secondary" disabled={player.hand.length >= 256} onClick={() => updatePlayer((p, draft) => p.hand.push({ uid: uid(draft, 'sandbox-card'), definitionId: addCard, generated: true }))}>加入手牌</button>
      </div>
      <ul className="sandbox-hand-list">{player.hand.map(item => <li key={item.uid}>{catalog.cards[item.definitionId]?.name ?? item.definitionId} <button className="text-button" onClick={() => updatePlayer(p => { p.hand = p.hand.filter(c => c.uid !== item.uid); })}>移除</button></li>)}</ul>
      <div className="inline-actions">
        <button className="button primary" onClick={applyScene}>应用局面</button>
        <button className="button secondary" onClick={() => setScene(structuredClone(state))}>载入当前局面</button>
      </div>
      {error && <p role="alert">{error}</p>}
    </details>
    {state.ended && <p role="status">对局结束。可重新应用局面继续测试。</p>}
    <Game game={getPlayerView(state, viewer)} connected sendChoice={choose} onDisconnect={close} onInspectFault={(_, blockId) => setError(`出错积木 ${blockId ?? '未知'}，请返回编辑检查。`)} sandbox />
  </section>;
}

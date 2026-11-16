import { asNumber, displayValue, isInfinite } from '../shared/effectValues';
import { useState } from 'react';
import { Game } from '../components/Play';
import { advance, applyCommand, cpuCommand, createGame, getPlayerView } from '../engine/game';
import { stat, uid } from '../engine/helpers';
import { grantReserve } from '../engine/reserves';
import { defaultDeck, definitions } from '../shared/sample';
import { PANEL_LABELS } from '../shared/labels';
import type { Catalog, Definition, GameState, Player, Task } from '../shared/types';
import { t, tp } from '../shared/text';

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
  if (draft.kind === 'reserve') grantReserve(state, draft, state.players[0].id, 3, 1);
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
    if (draft.kind === 'reserve') return 'turnStart';
    return draft.kind === 'card' && draft.cardType === 'battle' ? 'battle' : 'standby';
  });
  const [state, setState] = useState(() => startScene(scene, actor, phase, opponent));
  const [error, setError] = useState('');
  const [sceneEpoch, setSceneEpoch] = useState(0);
  const [addCard, setAddCard] = useState(draft.kind === 'card' ? draft.id : Object.keys(catalog.cards)[0]);
  const player = scene.players.find(p => p.id === selected)!;
  const map = catalog.maps[scene.mapId];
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

  function applyScene() {
    try { setState(startScene(scene, actor, phase, opponent)); setSceneEpoch(value => value + 1); setError(''); }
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
    <header className="sandbox-header"><h1>{t('workshop.jsxp.2', { p0: tp(draft.name) })}</h1><button className="button secondary" onClick={close}>{t('workshop.jsx.24')}</button></header>
    <details className="panel sandbox-setup" open>
      <summary>{t('workshop.jsx.25')}</summary>
      <p>{t('workshop.jsx.26')}</p>
      <div className="sandbox-fields">
        <label>{t('workshop.value_2.4')}<select value={scene.mapId} onChange={event => {
          const next = catalog.maps[event.target.value];
          changeBoard(next.id, Number(Object.keys(next.spawns)[0]));
        }}>
          {maps.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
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
        <label>{t('workshop.value_1.5')}<select value={player.characterId} onChange={event => updatePlayer((p, draft) => {
          p.characterId = event.target.value;
          p.hp = Math.min(asNumber(p.hp), Number(stat(draft, p.id, 'maxHp')));
          p.recovery = stat(draft, p.id, 'rec');
        })}>{Object.values(catalog.characters).filter(character => character.role === 'player').map(character => <option key={character.id} value={character.id}>{character.name}</option>)}</select></label>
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
        <label>{t('workshop.jsx.40')}<select value={addCard} onChange={event => setAddCard(event.target.value)}>{Object.values(catalog.cards).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <button className="button secondary" disabled={player.hand.length >= 256} onClick={() => updatePlayer((p, draft) => p.hand.push({ uid: uid(draft, 'sandbox-card'), definitionId: addCard, generated: true }))}>{t('workshop.jsx.41')}</button>
      </div>
      <ul className="sandbox-hand-list">{player.hand.map(item => <li key={item.uid}>{catalog.cards[item.definitionId]?.name ?? item.definitionId} <button className="text-button" onClick={() => updatePlayer(p => { p.hand = p.hand.filter(c => c.uid !== item.uid); })}>{t('workshop.jsx.42')}</button></li>)}</ul>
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

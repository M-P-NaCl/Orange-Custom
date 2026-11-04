export const PROTOCOL_VERSION = 1;
export const CONTENT_VERSION = 1;
export const RULE_VERSION = 'oj-normal-3.30.1-forge-1';
export const APP_VERSION = '0.1.0';
declare const __BUILD_ID__: string;
export const BUILD_ID = typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : 'development';
export const EFFECT_LIMIT = 10_000;

export type ContentKind = 'card' | 'character' | 'map';
export type CardType = 'boost' | 'battle' | 'trap' | 'event' | 'gift' | 'banner';
export type PanelType = 'neutral' | 'bonus' | 'drop' | 'draw' | 'warp' | 'encounter' | 'home' | 'boss' | 'move' | 'moveBonus' | 'moveDrop' | 'slide' | 'ice' | 'warpMove' | 'warpNode' | 'goo' | 'heal' | 'damage';
export type Hook = 'onPlay' | 'chapterStart' | 'chapterEnd' | 'turnStart' | 'turnEnd' | 'onDraw' | 'onTake' | 'onDiscard' | 'beforeMove' | 'afterMove' | 'onLand' | 'beforeBattle' | 'afterBattle' | 'onDamage' | 'onKO' | 'onRecover' | 'onNorma' | 'onCardPlayed' | 'onTrap';
export type Stat = 'hp' | 'maxHp' | 'stars' | 'wins' | 'atk' | 'def' | 'eva' | 'rec' | 'level' | 'position' | 'handSize' | 'move';
export type Value = number | string | boolean | Value[];
export type Expr =
  | { op: 'literal'; value: Value; id?: string }
  | { op: 'variable'; name: string; id?: string }
  | { op: 'memory'; name: string; id?: string }
  | { op: 'read'; target: Expr; stat: Stat; id?: string }
  | { op: 'context'; key: 'self' | 'target' | 'eventPlayer' | 'amount' | 'chapter' | 'players' | 'opponents' | 'panel' | 'panels' | 'hand' | 'battleOpponent'; id?: string }
  | { op: 'binary'; operator: '+' | '-' | '*' | '/' | '%' | '==' | '!=' | '<' | '<=' | '>' | '>=' | 'and' | 'or'; left: Expr; right: Expr; id?: string }
  | { op: 'not'; value: Expr; id?: string }
  | { op: 'random'; min: Expr; max: Expr; id?: string }
  | { op: 'list'; items: Expr[]; id?: string }
  | { op: 'length'; list: Expr; id?: string }
  | { op: 'at'; list: Expr; index: Expr; id?: string };
export type Statement =
  | { op: 'set'; name: string; value: Expr; id?: string }
  | { op: 'remember'; name: string; value: Expr; id?: string }
  | { op: 'activate'; duration: Expr; unit: 'turn' | 'chapter' | 'battle'; id?: string }
  | { op: 'revive'; target: Expr; hp: Expr; id?: string }
  | { op: 'battle'; target: Expr; id?: string }
  | { op: 'transferCard'; target: Expr; card: Expr; id?: string }
  | { op: 'change'; target: Expr; stat: 'hp' | 'stars' | 'wins' | 'maxHp'; amount: Expr; id?: string }
  | { op: 'heal'; target: Expr; amount: Expr; id?: string }
  | { op: 'damage'; target: Expr; amount: Expr; id?: string }
  | { op: 'draw'; target: Expr; count: Expr; mode: 'draw' | 'take'; id?: string }
  | { op: 'giveCard'; target: Expr; cardId: string; id?: string }
  | { op: 'discard'; target: Expr; count: Expr; id?: string }
  | { op: 'move'; target: Expr; panel: Expr; id?: string }
  | { op: 'panel'; panel: Expr; panelType: PanelType; id?: string }
  | { op: 'status'; target: Expr; stat: 'atk' | 'def' | 'eva' | 'rec' | 'move' | 'maxHp'; amount: Expr; duration: Expr; unit: 'turn' | 'chapter' | 'battle'; id?: string }
  | { op: 'if'; condition: Expr; then: Statement[]; else: Statement[]; id?: string }
  | { op: 'repeat'; count: Expr; body: Statement[]; id?: string }
  | { op: 'while'; condition: Expr; body: Statement[]; id?: string }
  | { op: 'forEach'; list: Expr; name: string; body: Statement[]; id?: string }
  | { op: 'choose'; options: Expr; name: string; label: string; id?: string }
  | { op: 'log'; text: string; id?: string };
export interface Script { event: Hook; body: Statement[] }
export interface ContentBase {
  id: string; kind: ContentKind; name: string; description: string; author: string; revision: number;
  image?: string; scripts: Script[]; workspace?: Record<string, unknown>;
}
export interface CardDefinition extends ContentBase {
  kind: 'card'; cardType: CardType; cost: number; level: number; maxCopies: number; hyper: boolean;
}
export interface CharacterDefinition extends ContentBase {
  kind: 'character'; role: 'player' | 'wild' | 'boss'; hp: number; atk: number; def: number; eva: number; rec: number; hyperId?: string; stars: number;
}
export interface Panel { id: string; x: number; y: number; type: PanelType; exits: string[]; label?: string; warpGroup?: number; multiplier?: number }
export type FieldEvent = 'regeneration' | 'charity' | 'randomWarp' | 'miracle' | 'airRaid' | 'battlefield' | 'mineLayer' | 'sprint' | 'homeRoulette' | 'freeze' | 'goo' | 'amplify' | 'backtrack' | 'bomber' | 'confusion' | 'mystery' | 'treasure' | 'spores';
export interface MapDefinition extends ContentBase {
  kind: 'map'; panels: Panel[]; spawns: Record<string, string[]>; wildIds: string[]; bossId: string; events: FieldEvent[]; mineCardId?: string; sporeCardIds?: string[];
}
export type Definition = CardDefinition | CharacterDefinition | MapDefinition;
export interface ContentPack { format: 'orange-forge'; version: number; name: string; definitions: Definition[] }
export interface Catalog { cards: Record<string, CardDefinition>; characters: Record<string, CharacterDefinition>; maps: Record<string, MapDefinition> }
export interface CardInstance { uid: string; definitionId: string; blank?: boolean; generated?: boolean; originId?: string }
export interface Status { id: string; sourceId: string; sourcePlayer: string; stat: string; amount: number; remaining: number; unit: 'turn' | 'chapter' | 'battle' }
export interface Player {
  id: string; name: string; characterId: string; seat: number; cpu: boolean; disconnected: boolean;
  hp: number; stars: number; wins: number; level: number; norma: 'stars' | 'wins'; position: string; home: string;
  hand: CardInstance[]; statuses: Status[]; ko: boolean; recovery: number; usedCard: boolean; turns: number;
}
export interface Npc { id: string; characterId: string; hp: number; stars: number; statuses: Status[]; boss: boolean; defeats: number }
export interface Trap { card: CardInstance; owner: string; panel: string; hidden: boolean }
export interface ActiveEffect { sourceId: string; owner: string; remaining: number; unit: 'turn' | 'chapter' | 'battle' }
export interface GameEvent { seq: number; chapter: number; text: string; kind: 'info' | 'roll' | 'card' | 'battle' | 'error' | 'norma'; player?: string; blockId?: string; sourceId?: string }
export interface Battle { attacker: string; defender: string; choices: Record<string, string | null>; revealed: boolean; strike: number; attackRoll?: number; currentAttacker?: string; currentDefender?: string; bonusWin?: boolean; resumeMovement?: number }
export interface PendingChoice { id: string; actor: string; kind: 'standby' | 'recover' | 'path' | 'warpNode' | 'challenge' | 'home' | 'defense' | 'battleCard' | 'norma' | 'discard' | 'effect'; label: string; options: { value: string; label: string }[] }
export interface EffectContext { self: string; target: string; eventPlayer: string; amount: number; panel: string }
export interface Activation { sourceId: string; context: EffectContext; hook: Hook; cardUid?: string; cost?: number; discard?: boolean; place?: 'trap' | 'banner' }
export interface EffectSession { activation: Activation; answers: string[] }
export type Task = { type: string; player?: string; target?: string; amount?: number; panel?: string; hook?: Hook; sourceId?: string; cardUid?: string };
export interface GameState {
  id: string; rules: string; catalog: Catalog; mapId: string; rng: number; chapter: number; turn: number; players: Player[];
  deck: CardInstance[]; discard: CardInstance[]; traps: Trap[]; banners: Trap[]; npcs: Npc[]; disabled: string[]; activeEffects: ActiveEffect[]; memory: Record<string, Record<string, Value>>;
  events: GameEvent[]; nextId: number; revision: number; tasks: Task[]; pending?: PendingChoice; effect?: EffectSession;
  battle?: Battle; movement: number; movementSteps: number; panelOverrides: Record<string, PanelType>; chapterOverrides: Record<string, PanelType>;
  activeFieldEvents: FieldEvent[]; bombs: { panel: string; chapter: number }[]; pickups: { panel: string; kind: 'stars' | 'hyper' | 'spore'; cardId?: string }[];
  chainSteps: number;
  bossActive: boolean; bossDefeated: boolean; bossScheduled: boolean; winner?: string; ended: boolean;
}
export interface PlayerSetup { id: string; name: string; characterId: string; deck: string[]; cpu?: boolean }
export interface PlayerCommand { id: string; choiceId: string; value: string }
export interface PlayerView extends Omit<GameState, 'rng' | 'deck' | 'discard' | 'players' | 'tasks' | 'effect' | 'nextId' | 'traps' | 'battle' | 'memory' | 'chainSteps'> {
  players: (Omit<Player, 'hand'> & { hand: CardInstance[]; handCount: number })[];
  deckCount: number; discardCount: number; traps: { panel: string; owner?: string; card?: CardInstance }[];
  battle?: Omit<Battle, 'choices'> & { choices: Record<string, string | null> };
  you: string;
}
export interface LobbySeat { id: string; name: string; characterId: string; deck: string[]; connected: boolean; ready: boolean }
export interface RoomView { id: string; name: string; hostId: string; seats: LobbySeat[]; mapId: string; catalog: Catalog; submissions: { id: string; name: string; author: string; count: number }[]; game?: PlayerView; running: boolean }
export type ClientMessage =
  | { type: 'hello'; protocol: number; rules: string; build: string; name: string; token?: string; hostKey?: string }
  | { type: 'create'; name: string }
  | { type: 'join'; roomId: string }
  | { type: 'configure'; characterId: string; deck: string[]; ready: boolean }
  | { type: 'map'; mapId: string }
  | { type: 'submit'; pack: ContentPack }
  | { type: 'approve'; submissionId: string; accept: boolean }
  | { type: 'start' }
  | { type: 'command'; command: PlayerCommand }
  | { type: 'catalog'; hashes: string[] }
  | { type: 'leave' }
  | { type: 'ping' };
export type ServerMessage =
  | { type: 'welcome'; token: string; playerId: string; roomId?: string; rooms: { id: string; name: string; count: number; running: boolean }[] }
  | { type: 'room'; room: RoomView; catalogHashes: string[] }
  | { type: 'content'; entries: { hash: string; definition: Definition }[] }
  | { type: 'error'; message: string }
  | { type: 'pong' };

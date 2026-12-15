/**
 * FB-088（真人 2026-11-23 10:41）：卡组预设。
 *
 * 一句话说清这是什么：玩家事先攒好「一份 10 张自己作品的卡组」，进房间时一键填成本局的构筑，
 * 不必每次开局前逐张加减十次。预设**不是作品**、也不进服务端：
 * 它只是这台浏览器站点数据里的一张引用清单（存的是卡片定义 ID），换一台电脑得重新攒。
 *
 * 口径（写在 FB-088 / FB-089 的 confirm 里，可以打回）：
 * - 一份预设固定 **10 张**（`DECK_PRESET_CARDS`）。FB-089 的「卡组数量 20 张」那一档因此要挑**两份**预设，
 *   而不是把一份预设撑到 20 张——两份预设＝两套思路拼一局，这正是他要的形状。
 * - 预设里只存卡片 ID 与份数，不存作品本体：房间里的内容可能与本机工坊不同，
 *   所以「这张还能不能用、最多几份」全部在**套用的那一刻**按房间目录现算（`maxCopiesOf`），
 *   不在预设里写死。
 * - 超额修剪按 FB-089 那句：两份预设里某张卡合计超出它的携带上限时，只留合规的份数，
 *   剩下的直接少投（例：两份各 3 张、上限 3 → 这一张只进 3 份，整副变成 17 张）。
 *   少投之后不足 20 张也不自动补，「凑不满就不能准备」由等待室现成的闸门管。
 * - 本机最多存 `DECK_PRESET_LIMIT` 份预设，名字最长 `DECK_PRESET_NAME_LIMIT` 字，
 *   与作品名、席位昵称那两条同一档。
 */
import type { Catalog } from './types';
import { unavailableCardIds } from './content';

export interface DeckPreset { id: string; name: string; cards: string[] }

/** 一份预设装几张卡（＝FB-089 里「10 张」那一档的一副）。 */
export const DECK_PRESET_CARDS = 10;
/** 这台浏览器最多存几份预设：再多就该删掉不用的了，免得选择列表滚不完。 */
export const DECK_PRESET_LIMIT = 12;
/** 预设名长度，与席位昵称同一档。 */
export const DECK_PRESET_NAME_LIMIT = 24;
/** 站点数据里的键（与 `forge-name`、`forge-host-rooms:*` 那几条同一套前缀）。 */
export const DECK_PRESET_STORAGE_KEY = 'forge-deck-presets';

/** 读一处站点数据；没有站点数据的环境（单测里的 node）交回 undefined。 */
type MaybeStorage = { getItem(key: string): string | null; setItem(key: string, value: string): void } | undefined;
function siteStorage(): MaybeStorage {
  try { return typeof localStorage === 'undefined' ? undefined : localStorage; } catch { return undefined; }
}

/** 给新预设生成一个不与作品 ID 冲突的本地标识（作品 ID 不许以 `__` 开头，这里用 `preset-` 前缀）。 */
export function newDeckPresetId() {
  const rnd = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 10);
  return `preset-${rnd}`;
}

/**
 * 把站点数据里读出来的东西收成一份能用的清单：认不出的条目整条丢掉（不静默改数据），
 * 名字夹长度、卡片裁到 10 张、上限之外的预设裁掉，ID 重复的只留第一份。
 */
export function normalizeDeckPresets(input: unknown): DeckPreset[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>(); const out: DeckPreset[] = [];
  for (const raw of input.slice(0, DECK_PRESET_LIMIT)) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Partial<DeckPreset>;
    const id = typeof item.id === 'string' && item.id ? item.id : '';
    const name = typeof item.name === 'string' ? item.name.trim().slice(0, DECK_PRESET_NAME_LIMIT) : '';
    if (!id || !name || seen.has(id)) continue;
    const cards = Array.isArray(item.cards) ? item.cards.filter(card => typeof card === 'string' && card).slice(0, DECK_PRESET_CARDS) : [];
    seen.add(id);
    out.push({ id, name, cards });
  }
  return out;
}

export function loadDeckPresets(storage: MaybeStorage = siteStorage()): DeckPreset[] {
  const raw = storage?.getItem(DECK_PRESET_STORAGE_KEY);
  if (!raw) return [];
  try { return normalizeDeckPresets(JSON.parse(raw)); } catch { return []; }
}

/** 写回站点数据（配额满、无痕模式写不进去都不让界面崩，交回 false 让调用处提示一句）。 */
export function saveDeckPresets(presets: readonly DeckPreset[], storage: MaybeStorage = siteStorage()): boolean {
  if (!storage) return false;
  try { storage.setItem(DECK_PRESET_STORAGE_KEY, JSON.stringify(normalizeDeckPresets(presets))); return true; } catch { return false; }
}

/**
 * 一张卡在**这间房**里现在处于什么状态。三种情况要分开报，因为该说什么话完全不同：
 * - `ready`：能投，最多几份看 `deckPresetLimitOf`。
 * - `missing`：房间目录里压根查不到这件作品——参加者本机攒的预设引用了一件**还没上传到房间**的作品
 *   （真人 2026-11-23 12:23：「多人局参加者的预设里包含房间内暂时没有的作品时需要提醒“作品未上传”」）。
 * - `blocked`：房里有这件作品，但这局用不了（脚本失效被禁用、是 Hyper、是起步卡、或「卡组携带上限」写 0）。
 * `unavailable` 不传时按这份目录现算一遍禁用清单（与等待室构筑同一判据）。
 */
export type DeckPresetCardState = 'ready' | 'missing' | 'blocked';
export function deckPresetCardState(catalog: Catalog, cardId: string, unavailable?: readonly string[]): DeckPresetCardState {
  const card = catalog.cards[cardId];
  if (!card) return 'missing';
  const blocked = unavailable ?? unavailableCardIds(catalog);
  // DEV-205：起步卡也进不了预设——它占独立起步槽，不与卡组里的普通卡混投。
  if (blocked.includes(cardId) || card.hyper || card.starter || card.maxCopies <= 0) return 'blocked';
  return 'ready';
}

/** 一份预设里各有几张属于「未上传」与「本局用不了」（下拉那一行就地标出来，不必等套完才知道）。 */
export function deckPresetIssueCounts(preset: DeckPreset | undefined, catalog: Catalog, unavailable?: readonly string[]) {
  const counts = { missing: 0, blocked: 0 };
  if (!preset) return counts;
  for (const cardId of preset.cards) {
    const state = deckPresetCardState(catalog, cardId, unavailable);
    if (state === 'missing') counts.missing++;
    else if (state === 'blocked') counts.blocked++;
  }
  return counts;
}

/**
 * 这份预设里此刻还能进本局的卡片份数清单：把「本机做的、进房间却用不了」的那几张悄悄跳掉。
 * 判据与等待室构筑那一份同源（非 Hyper、未被禁用、携带上限 > 0、房间目录里查得到）。
 */
export function deckPresetLimitOf(catalog: Catalog, cardId: string, unavailable?: readonly string[]): number {
  if (deckPresetCardState(catalog, cardId, unavailable) !== 'ready') return 0;
  return catalog.cards[cardId].maxCopies;
}

/**
 * FB-088 ＋ FB-089：把挑中的预设（10 张那一档一份、20 张那一档两份）拼成本局卡组。
 * 按预设顺序、预设内顺序逐张投入，撞上限就少投、牌位满了就停，所以：
 * 只挑一份 → 10 张；两份合计某张超额 → 少掉那几张（他举的例子：17 / 20）。
 */
export function applyDeckPresets(
  presets: readonly DeckPreset[],
  options: { size: number; maxCopiesOf: (cardId: string) => number },
): string[] {
  const deck: string[] = []; const counts = new Map<string, number>();
  for (const preset of presets) {
    if (deck.length >= options.size) break;
    for (const cardId of preset.cards) {
      if (deck.length >= options.size) break;
      const limit = options.maxCopiesOf(cardId);
      if (limit <= 0) continue;
      const held = counts.get(cardId) ?? 0;
      if (held >= limit) continue;
      counts.set(cardId, held + 1);
      deck.push(cardId);
    }
  }
  return deck;
}

/** 套用之后少投了哪些，以及**为什么少投**（未上传／本局用不了／超出携带上限或牌位已满），外加离牌位上限还差几张。 */
export type DeckPresetDropReason = 'missing' | 'blocked' | 'limit';
export interface DeckPresetDrop { id: string; count: number; reason: DeckPresetDropReason }
export function deckPresetShortfall(
  presets: readonly DeckPreset[],
  options: { size: number; maxCopiesOf: (cardId: string) => number; stateOf?: (cardId: string) => DeckPresetCardState },
) {
  const offered = new Map<string, number>();
  for (const preset of presets) for (const cardId of preset.cards) offered.set(cardId, (offered.get(cardId) ?? 0) + 1);
  const applied = applyDeckPresets(presets, options);
  const kept = new Map<string, number>();
  for (const cardId of applied) kept.set(cardId, (kept.get(cardId) ?? 0) + 1);
  const dropped: DeckPresetDrop[] = [];
  for (const [cardId, count] of offered) {
    const short = count - (kept.get(cardId) ?? 0);
    if (short <= 0) continue;
    // 「为什么少投」分开报：作品没上传到房间、房里有但这局用不了、还是单纯撞了每张上限／牌位。
    const state = options.stateOf?.(cardId);
    dropped.push({ id: cardId, count: short, reason: state === 'missing' ? 'missing' : state === 'blocked' ? 'blocked' : 'limit' });
  }
  return { applied, dropped, unfilled: Math.max(0, options.size - applied.length) };
}

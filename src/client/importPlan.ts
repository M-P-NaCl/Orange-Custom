import { CONTENT_VERSION, type ContentPack, type Definition } from '../shared/types';
import { validatePack } from '../shared/content';
import { inlineReservesOf } from '../shared/inlineReserves';

/**
 * FB-042：批量导入时的「作品 + 它需要的别的作品」闭包。
 * 导入面板要求：勾上一条作品，同批候选里被它引用、而且本地库里又没有替身可退回的作品要跟着勾上；
 * 判定范围与 confirm 写的一致——效果引用（脚本与节点图里的 reserveId / cardId、按 ID 查找对象的 values.id）
 * 加上结构性引用（地图 bossId / wildIds / mineCardId / sporeCardIds、角色 hyperId）。
 * 卡内储备随所属作品（FB-054 之后卡片与角色都能带）本体一起进，不在这里出现。
 */
export function definitionReferenceIds(definition: Definition): string[] {
  const found = new Set<string>();
  const add = (value: unknown) => { if (typeof value === 'string' && value) found.add(value); };
  const literalId = (value: unknown) => {
    if (value && typeof value === 'object' && (value as Record<string, unknown>).op === 'literal') add((value as Record<string, unknown>).value);
    else add(value);
  };
  const own = new Set<string>([definition.id, ...inlineReservesOf(definition).map(reserve => reserve.id)]);
  // 与 AI 导出清单（shared/aiEffects.effectReferenceIds）同一套认法：任何一层里出现的
  // reserveId / cardId 字符串，以及 { $ref: 种类, id: 作品 ID } 这种对象引用。
  const walk = (value: unknown) => {
    if (!value || typeof value !== 'object') return;
    const record = value as Record<string, unknown>;
    if (typeof record.$ref === 'string' && typeof record.id === 'string') found.add(record.id);
    for (const [key, child] of Object.entries(record)) {
      if ((key === 'reserveId' || key === 'cardId' || key === 'subgraphId') && typeof child === 'string') found.add(child);
      walk(child);
    }
  };
  for (const owner of [definition, ...inlineReservesOf(definition)]) {
    for (const script of owner.scripts ?? []) walk(script);
    if (owner.passiveEffect) walk(owner.passiveEffect);
    for (const graph of owner.effectGraph?.graphs ?? []) for (const node of graph.nodes) {
      // 「查找对象」这类节点有两种按 ID 的接法：config 里直接写死（config.object 是种类），
      // 以及把 ID 当参数从数据线接进来（AI 侧的 effectReferenceIds 认的是 values.id 直接放 ID 的那种，
      // 工坊里更常见的是接一个「文本」值，所以 {op:'literal',value:'x'} 这种也算一条引用）。
      if (node.type === 'lookup') { add(node.config.id); literalId(node.values.id); }
      walk(node.values);
      walk(node.config);
    }
  }
  const map = definition as unknown as { bossId?: string; wildIds?: string[]; mineCardId?: string; sporeCardIds?: string[]; hyperId?: string };
  add(map.bossId); add(map.mineCardId); add(map.hyperId);
  for (const id of map.wildIds ?? []) add(id);
  for (const id of map.sporeCardIds ?? []) add(id);
  // DEV-241：角色／礼物卡附加的独立主动效果也是跨作品引用——导入勾选时要把被引的那几件一起带进来。
  for (const id of (definition as { activeIds?: string[] }).activeIds ?? []) add(id);
  for (const id of own) found.delete(id);
  return [...found];
}

/**
 * 从「人已勾选的候选」出发求引用闭包。
 * `existing` 是本地库里已有的作品 ID：勾选的那项会覆盖它，没勾选就退回旧版本，引用照样能满足，
 * 因此不必强制带上——这正是需求里那句「默认不勾选会导致覆盖的作品，除非有其它新作品引用了更新的老作品」。
 * 返回 `{ selected, auto }`：selected 是最终应导入的 ID 集，auto 是「本人没点、纯因为被引用才进来」的那些。
 */
export function importReferenceClosure(candidates: readonly Definition[], picked: ReadonlySet<string>, existing: ReadonlySet<string>): { selected: Set<string>; auto: Set<string> } {
  const pool = new Set(candidates.map(candidate => candidate.id));
  const selected = new Set<string>();
  const auto = new Set<string>();
  const queue: string[] = [];
  // 先按勾选顺序走一遍，再补被引用带进来的：这样「auto」只包含纯粹被引用拉进来的项。
  for (const candidate of candidates) if (picked.has(candidate.id)) queue.push(candidate.id);
  let cursor = 0;
  while (cursor < queue.length) {
    const id = queue[cursor++];
    if (selected.has(id)) continue;
    selected.add(id);
    const definition = candidates.find(candidate => candidate.id === id);
    if (!definition) continue;
    for (const ref of definitionReferenceIds(definition)) {
      if (!pool.has(ref) || selected.has(ref) || existing.has(ref)) continue;
      if (!picked.has(ref)) auto.add(ref);
      queue.push(ref);
    }
  }
  return { selected, auto };
}

/** 把选中的作品合成一个可直接 POST 的内容包；选择不为空时才建包（validatePack 要求至少一项）。 */
export function pickPack(packName: string, candidates: readonly Definition[], selected: ReadonlySet<string>): ContentPack | undefined {
  const kept = candidates.filter(candidate => selected.has(candidate.id));
  if (!kept.length) return undefined;
  return validatePack({ format: 'orange-forge', version: CONTENT_VERSION, name: packName, definitions: kept.map(candidate => structuredClone(candidate)) });
}

/**
 * DEV-188：导入／提交那几处的默认勾选策略（从 ImportPicker 原样搬来）——
 * 除「目标里已经有这件」（内容一字不差 `same`，或同 ID 会覆盖 `revision`）之外的全部默认勾上；
 * 会被别项引用带进来的那些一开始不进勾选集，好让它们由闭包补进来并标成「随引用作品自动勾选」。
 * `existing` 的判定与 importReferenceClosure 用同一份：revision 或 same 任一成立即算已有。
 */
export function isImportPickExisting(item: { same?: boolean; revision?: number }): boolean {
  return item.revision !== undefined || !!item.same;
}

/** 默认勾选集：排除「已有」与「会被引用带进来」的项（见 isImportPickExisting）。 */
export function importDefaultPicks<T extends { definition: Definition; same?: boolean; revision?: number }>(candidates: readonly T[]): Set<string> {
  const already = new Set(candidates.filter(isImportPickExisting).map(item => item.definition.id));
  const referenced = new Set(candidates
    .filter(item => !already.has(item.definition.id))
    .flatMap(item => definitionReferenceIds(item.definition)));
  return new Set(candidates
    .filter(item => !already.has(item.definition.id) && !referenced.has(item.definition.id))
    .map(item => item.definition.id));
}

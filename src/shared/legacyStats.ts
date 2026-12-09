// 闪避属性的统一简称是 evd，早期内容与旧存档把它写作 eva；手牌上限 handKeep 也是后加的角色字段。
// 载入时按下面的规则升级旧数据，因此旧 `.ojpack`、`library.json`、旧房间的冻结内容和本机草稿
// 都能继续读取，且升级前的默认手牌数与原规则一致（三张）。
// 升级只认这些固定位置，作者自定义的变量名、结构字段名和作品 ID 不受影响。
import { DEFAULT_CARD_USES, DEFAULT_HAND_KEEP, type Definition } from './types';
import { propertyKits } from './graph/convenience';

export const EVASION_STAT = 'evd';
export const LEGACY_EVASION_STAT = 'eva';
// 2026-12-09：骰子数量倍率旧值并入「骰子数量」（diceCount ＋ ×）——语句与节点 config 都走这条升级。
export const LEGACY_DICE_MULTIPLY_STAT = 'diceMultiply';
export const MERGED_DICE_STAT = 'diceCount';
const BASE_PREFIX = 'base_';
// read / passiveModifier 语句与「获取属性」相关节点的属性名参与升级。
const evadePropertyOps = new Set(['read', 'passiveModifier']);
const recordSources = new Set(['record', 'field', 'updateField']);
// 这些节点用属性名做配置，配置里的 eva 同样要升级。
const namedPropertyKits = new Set([...propertyKits, 'kit:compareUnits']);

type UnknownRecord = Record<string, unknown>;
const isRecord = (value: unknown): value is UnknownRecord => !!value && typeof value === 'object' && !Array.isArray(value);
const legacyNames = new Set([LEGACY_EVASION_STAT, `${BASE_PREFIX}${LEGACY_EVASION_STAT}`]);
const renamedName = (name: string) => name.replace(LEGACY_EVASION_STAT, EVASION_STAT);

/** 旧脚本与表达式：read / passiveModifier 的 stat 字段，以及旧版读取节点的 property 配置。 */
function upgradeProgram(node: unknown): unknown {
  if (Array.isArray(node)) {
    let changed = false;
    const items = node.map(item => { const next = upgradeProgram(item); if (next !== item) changed = true; return next; });
    return changed ? items : node;
  }
  if (!isRecord(node)) return node;
  const result: UnknownRecord = {};
  let changed = false;
  // 2026-12-09：骰子数量倍率旧值（stat: diceMultiply）并入「骰子数量」——改写为 diceCount ＋ 运算 ×；
  // 已经带 operator 的（新作品）不动，缺省推断那条兜底也还在。
  const mergeDice = node.op === 'passiveModifier' && node.stat === LEGACY_DICE_MULTIPLY_STAT && !Object.hasOwn(node, 'operator');
  for (const [key, child] of Object.entries(node)) {
    const rename = (key === 'stat' && child === LEGACY_EVASION_STAT && evadePropertyOps.has(String(node.op)))
      || (key === 'property' && typeof child === 'string' && legacyNames.has(child));
    const next = mergeDice && key === 'stat' ? MERGED_DICE_STAT : rename ? renamedName(String(child)) : upgradeProgram(child);
    if (next !== child) changed = true;
    result[key] = next;
  }
  if (mergeDice) { result.operator = '*'; changed = true; }
  return changed ? result : node;
}

/** 节点图：节点 config 的属性名，以及「获取属性」节点输出端口的连线。 */
function upgradeGraph(graph: unknown): unknown {
  if (!isRecord(graph) || !Array.isArray(graph.nodes)) return graph;
  const sourceNodes = graph.nodes as unknown[];
  const sourceEdges = Array.isArray(graph.edges) ? graph.edges as unknown[] : undefined;
  const propertyPorts = new Map<string, boolean>();
  for (const node of sourceNodes) {
    if (!isRecord(node) || typeof node.id !== 'string') continue;
    // 结构实例的「获取属性」输出用作者自己的字段名，不参与属性名升级。
    const fromRecord = isRecord(node.config) && recordSources.has(String((node.config as UnknownRecord).recordId))
      || isRecord(node.values) && isRecord((node.values as UnknownRecord).object) && '$record' in ((node.values as UnknownRecord).object as UnknownRecord);
    propertyPorts.set(node.id, node.type === 'properties' && !fromRecord);
  }
  const namedPropertyNode = (node: UnknownRecord) => node.type === 'legacy:property' || namedPropertyKits.has(String(node.type));
  const nodes = sourceNodes.map(node => {
    if (!isRecord(node) || !isRecord(node.config)) return node;
    const config = node.config as UnknownRecord;
    const renameStat = config.stat === LEGACY_EVASION_STAT;
    const renameProperty = typeof config.property === 'string' && legacyNames.has(config.property) && namedPropertyNode(node);
    // 2026-12-09：骰子数量倍率旧值并入「骰子数量」——节点 config 改写为 diceCount ＋ 运算 ×（带 operator 的不动）。
    const mergeDice = config.stat === LEGACY_DICE_MULTIPLY_STAT && !Object.hasOwn(config, 'operator');
    if (!renameStat && !renameProperty && !mergeDice) return node;
    return { ...node, config: { ...config, ...(renameStat ? { stat: EVASION_STAT } : {}), ...(mergeDice ? { stat: MERGED_DICE_STAT, operator: '*' } : {}), ...(renameProperty ? { property: renamedName(String(config.property)) } : {}) } };
  });
  const edges = sourceEdges?.map(edge => {
    if (!isRecord(edge) || typeof edge.sourcePort !== 'string' || !legacyNames.has(edge.sourcePort)) return edge;
    // 「获取属性」的输出端口直接用属性名，旧图的连线要跟着改名。
    if (!propertyPorts.get(String(edge.source))) return edge;
    return { ...edge, sourcePort: renamedName(edge.sourcePort) };
  });
  const nodesChanged = nodes.some((node, index) => node !== sourceNodes[index]);
  const edgesChanged = !!edges && edges.some((edge, index) => edge !== sourceEdges![index]);
  return nodesChanged || edgesChanged ? { ...graph, nodes, ...(edges ? { edges } : {}) } : graph;
}

function upgradeDocument(document: unknown): unknown {
  if (!isRecord(document) || !Array.isArray(document.graphs)) return document;
  let changed = false;
  const graphs = document.graphs.map(graph => { const next = upgradeGraph(graph); if (next !== graph) changed = true; return next; });
  return changed ? { ...document, graphs } : document;
}

/** 作品定义：角色字段、常驻数值、脚本、节点图与卡内储备。 */
function upgradeDefinition(definition: unknown): unknown {
  if (!isRecord(definition)) return definition;
  const result: UnknownRecord = { ...definition };
  let changed = false;
  if (definition.kind === 'character') {
    if (Object.hasOwn(definition, LEGACY_EVASION_STAT) && !Object.hasOwn(definition, EVASION_STAT)) {
      result.evd = definition[LEGACY_EVASION_STAT]; delete result.eva; changed = true;
    }
    // 旧角色没有手牌上限字段，补上原规则的三张上限。
    if (typeof result.handKeep !== 'number') { result.handKeep = DEFAULT_HAND_KEEP; changed = true; }
    // FB-020：旧角色也没有「可用卡片次数」字段，补上默认一次（行为与旧规则完全一致）。
    if (typeof result.cardUses !== 'number') { result.cardUses = DEFAULT_CARD_USES; changed = true; }
  }
  if (isRecord(definition.passive) && Object.hasOwn(definition.passive, LEGACY_EVASION_STAT)) {
    const passive = { ...definition.passive };
    passive.evd = passive[LEGACY_EVASION_STAT]; delete passive.eva;
    result.passive = passive; changed = true;
  }
  for (const key of ['scripts', 'passiveEffect', 'effectGraph'] as const) {
    if (definition[key] === undefined) continue;
    const next = key === 'effectGraph' ? upgradeDocument(definition[key]) : upgradeProgram(definition[key]);
    if (next !== definition[key]) { result[key] = next; changed = true; }
  }
  if (Array.isArray(definition.inlineReserves)) {
    const reserves = definition.inlineReserves.map(upgradeDefinition);
    if (reserves.some((reserve, index) => reserve !== (definition.inlineReserves as unknown[])[index])) { result.inlineReserves = reserves; changed = true; }
  }
  return changed ? result : definition;
}

/** 升级内容包、单个作品或作品列表：eva 属性名改为 evd，角色缺失的手牌上限补默认值。未修改时返回原对象。 */
export function upgradeLegacyStats<T>(input: T): T {
  if (Array.isArray(input)) {
    const items = (input as unknown[]).map(upgradeDefinition);
    return (items.some((item, index) => item !== (input as unknown[])[index]) ? items : input) as T;
  }
  if (!isRecord(input)) return input;
  if (Array.isArray(input.definitions)) {
    const definitions = (input.definitions as Definition[]).map(upgradeDefinition);
    return (definitions.some((item, index) => item !== (input.definitions as unknown[])[index]) ? { ...input, definitions } : input) as T;
  }
  return (typeof input.kind === 'string' ? upgradeDefinition(input) : input) as T;
}

/** 旧对局状态里的闪避痕迹：状态修正的属性名与等待中的防御选项值。 */
export function upgradeLegacyStatKey(stat: string): string { return stat === LEGACY_EVASION_STAT ? EVASION_STAT : stat; }

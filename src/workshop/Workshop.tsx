import { writeClipboard } from '../client/platform';
import { downloadFile } from '../client/platform';
import { AiComposer, aiFingerprint } from './AiComposer';
import { BatchAiComposer } from './BatchAiComposer';
import { t, tp } from '../shared/text';
import { TagEditor } from './TagEditor';
import { CardText } from '../components/CardText';
import { HelpLabel, HelpTip, helpText } from '../components/HelpTip';
// DEV-188：导入清单、查找作品 ID 与属性表单里那些作品下拉统一换成通用作品选择窗口。
import { WorkPicker, WorkPickerField, type WorkPickerEntry } from '../components/WorkPicker';
import type { WorkPickerSummary } from '../shared/workPicker';
import { WorkshopFilters } from './WorkshopFilters';
import { collectWorkFilterOptions, EMPTY_WORK_FILTER, matchesWorkFilter, sortWorks, workFilterConditionCount, type WorkFilter, type WorkSort } from '../shared/workshopQuery';
import { MusicEditor } from './MusicEditor';
// FB-120（真人 2026-11-30，DEV-136）：作品「持有期间的展示」那一节控件（主属性页与卡内储备那一页共用同一份）。
// 哪些种类显示它由 shared/displayEffects.ts 的 `supportsDisplayEffect` 判——与对局里读不读这条同源。
import { DisplayEffectEditor } from './DisplayEffectEditor';
import { supportsDisplayEffect } from '../shared/displayEffects';
// FB-137（真人 2026-12-14「给全局效果增加场地特效」，DEV-192）：全局作品「场地特效」那一节控件
// （独立全局属性页与卡内全局页共用同一份）。只有 kind:'global' 显示它——与对局里 fieldFx 读不读同源。
// FB-143：场地卡（cardType:'field'）也显示同一份场地特效编辑器，并多一节场地背景图片编辑器。
import { FieldFxEditor } from './FieldFxEditor';
import { FieldBackgroundEditor } from './FieldBackgroundEditor';
import { asNumber, displayValue, isInfinite } from '../shared/effectValues';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, CheckSquare, Copy, Download, FlaskConical, CircleHelp, ImagePlus, Link2, MousePointer2, Play, Plus, Save, Search, SkipForward, Square, Trash2, Upload, Wand2, X } from 'lucide-react';
// FB-088（真人 2026-11-23 10:41）：卡组预设的两处入口之一（另一处在概览页），面板本体在 components/DeckPresets.tsx。
import { DeckPresetManager } from '../components/DeckPresets';
import { CONTENT_VERSION, type Activation, type CardInstance, type ContentKind, type ContentPack, type Definition, type DurationUnit, type FieldEvent, type GameState, type Hook, type MapDefinition, type PanelType, type ReserveDefinition } from '../shared/types';
import { ValidationNoticeError, decodePack, encodePack, mergePack, panelTypes, validatePack, droppedPlayerStartStars } from '../shared/content';
import { createPackLock, readOnlyImport, unlockedImport, verifyPackLock, withoutReadOnly } from '../shared/packLock';
import { storedPassphrase } from '../client/passphrase';
import { defaultDeck, definitions, samplePack, starterMap, toCatalog } from '../shared/sample';
import { CARD_LABELS, cardTypeLabel, contentWorkLabel, DURATION_LABELS, FIELD_LABELS, HOOK_LABELS, PANEL_LABELS, STAT_LABELS } from '../shared/labels';
import { createGame } from '../engine/game';
import { executeEffect, type EffectTrace } from '../engine/effects';
import { context, uid } from '../engine/helpers';
import { grantReserve } from '../engine/reserves';
import { Board } from '../components/Board';
// FB-060：作品库那一行也要能看见卡面／棋盘缩略——复用主页「随机作品」（HomeShowcase）那两份现成组件。
import { CardArt } from '../components/CardArt';
import { defaultActiveGraph, activeDefsFor, previewActiveInstance } from '../shared/active';
// FB-104 / FB-109（真人 2026-11-25 01:09 与 01:21）：这一行的标签按标签文字上色，
// 整行背景按卡片种类（Hyper 一律橙）——两处都只挂变量，深浅在 styles.css 里给。
import { tagChipStyle } from '../shared/tagPalette';
import { cardHueStyle } from '../shared/cardTypePalette';
import { ContentDetails, inspectDefinition, inspectPanel, type Inspection } from '../components/ContentDetails';
import { useInspectPress } from '../components/useInspectPress';
import { GameSandbox, initialScene } from './GameSandbox';
import { MapEditor } from './MapEditor';
import { HandCard } from '../components/HandCard';
import { CharacterCard } from '../components/CharacterCard';
import { ActiveCard } from '../components/ActiveCard';
import { effectText } from '../shared/effectText';
import { EffectEditor, type EditorHandle } from './EffectEditor';
// FB-142：模板编辑面直接挂 GraphEditor（与作品同一套节点图编辑器，不带属性页与 AI 编写）。
import { GraphEditor } from './GraphEditor';
import { GraphGuide } from './GraphGuide';
import type { GraphGuideContext } from './nodeCatalog';
import { reserveLinkMarkup } from '../shared/reserveLinks';
import { authoredContentLinks, contentLinkMarkup } from '../shared/contentLinks';
import { cardActivationLabel, passiveProgram } from '../shared/effectRoots';
// 动态费用（真人 2026-11-19）：那张专属图的生成与「关掉只隐藏」这一条口径都只在 shared/cardCost.ts 写一份。
import { dynamicCostPatch, hasCostGraph } from '../shared/cardCost';
import { walkEffectNodes } from '../shared/effectNodes';
import { EffectLocationError, type EffectLocation } from '../shared/effectErrors';
import { readGraphDraft, writeGraphDraft, listGraphDrafts } from '../client/graphDrafts';
// 新建作品时「创作者」那一栏默认填谁：读「设置」里那一组作者名（没设置就用原来的默认名）。
import { defaultAuthorName } from '../client/authorName';
import { synchronizeCardLibrary } from '../shared/graph/library';
import { inlineReservesOf, supportsInlineReserves } from '../shared/inlineReserves';
import { legacyTemplateCatalog, migrateSubgraphWorks, newSubgraphTemplate, subgraphTemplateNameLimit, templateDefinition, templateDisplayName, type SubgraphTemplate, type SubgraphTemplateKind } from '../shared/graph/subgraphTemplates';
import { sharedSubgraphDependencies } from '../shared/graph/sharedSubgraphs';
import { compileEffectGraph } from '../shared/graph/compiler';
import { chooseFileTemplates, downloadGraphFile, fileGraphChoices, readGraphFile } from './graphFiles';
import type { GraphFile } from '../shared/graph/graphFiles';
import { GraphSnapshotDialog } from './GraphSnapshotDialog';
import type { EffectGraphDocument } from '../shared/graph/types';
import { cloneGraphDocument } from '../shared/graph/editing';
import { migrateLegacyEffects, remapGraphReferences } from '../shared/graph/migration';
// FB-047：复制作品并自动重映射引用的那份口径挪到了 copyWorks.ts（房间分享也要用）。
import { copyDefinitions as shareCopyDefinitions } from './copyWorks';

interface Props { library: ContentPack; initial?: Definition; faultBlockId?: string; savePack: (pack: ContentPack) => Promise<void>; deleteWorks: (ids: string[]) => Promise<void>; updateSubgraphTemplates: (method: 'POST' | 'PATCH' | 'DELETE', payload: SubgraphTemplate | SubgraphTemplate[] | { id: string; displayName?: string }) => Promise<SubgraphTemplate[]>; /** FB-097 追加（dev 2026-11-23 18:24）：第二个参数是「怎么修」，给了就另起一行提示（不传就是原来那一条）。 */ notify: (message: string, fix?: string) => void; openSettings: () => void }
const newId = (kind: string) => `${kind}-${crypto.randomUUID().slice(0, 12)}`;
const kindLabels = { card: t('workshop.value_0.6'), character: t('workshop.value_1.5'), map: t('workshop.value_2.4'), reserve: t('workshop.value_3.4'), global: t('global.kind'), subgraph: t('subgraph.kind'), active: t('active.kind') };
const descriptionHint = helpText(t('common.description_annotation_hint'), t('workshop.jsx.137') + '、' + t('workshop.jsx.138') + '、' + t('workshop.jsx.139') + '、' + t('workshop.jsx.140') + '、' + t('workshop.description_other_links') + t('workshop.jsx.141'));
function newReserve(): ReserveDefinition {
  return { id: newId('reserve'), kind: 'reserve', name: t('workshop.value_4.5'), description: '', author: defaultAuthorName(), revision: 1, scripts: [], effectGraph: {version:2,graphs:[],variables:[],records:[]}, stacking: 'cross', unit: 'turn' };
}
function copyDefinitions(items: Definition[]): Definition[] {
  // FB-047：这份口径提到 src/workshop/copyWorks.ts，房间分享里的「保留双方」也用它。
  return shareCopyDefinitions(items);
}
function download(bytes: Uint8Array, name: string) { downloadFile(bytes, name, 'application/zip'); }
// FB-042：一次选多份文件时，同 ID 的作品只留后读到的那一份（服务端 mergePack 也是按 id 覆盖），
// 免得面板里出现两行同名同 ID、勾了也不知道进哪份。
function mergeImportCandidates(items: WorkPickerEntry[]) {
  const byId = new Map<string, WorkPickerEntry>();
  for (const item of items) byId.set(item.definition.id, item);
  return [...byId.values()];
}
export function Workshop({ library, initial, faultBlockId, savePack, deleteWorks, updateSubgraphTemplates, notify, openSettings }: Props) {
  // FB-040 原作者保护（返工）：真人反馈「加密导出」这个勾选离批量导出太远、本身位置也突兀，
  // 改成点下「导出工坊 / 导出所选」之后，在弹窗里当场决定要不要加密。pendingExport 就是这一份
  // 待导出的包、文件名、被跳过的只读作品数、导出后要不要提示，以及这台浏览器有没有作品密码。
  // pendingImport / lockPassword / lockError 仍是导入带锁内容包时的解锁面板状态（FB-042 之后，
  // 解锁或只读导入不再直接落库，而是把这份包的作品送进「选择要导入的作品」候选清单）。
  const [pendingExport, setPendingExport] = useState<{ pack: ContentPack; name: string; skipped: number; done: string; hasPassphrase: boolean }>();
  const [pendingImport, setPendingImport] = useState<{ pack: ContentPack; file: string }>();
  // FB-042：多份内容包 / 多件作品的导入先攒进这份候选，再交给「选择要导入的作品」面板挑。
  const [importCandidates, setImportCandidates] = useState<WorkPickerEntry[]>();
  // DEV-188：「查找作品 ID」从折叠清单改成打开通用作品选择窗口（复制模式）。
  const [referenceOpen, setReferenceOpen] = useState(false);
  const [lockPassword, setLockPassword] = useState('');
  const [lockError, setLockError] = useState('');
  const [filter, setFilter] = useState<ContentKind | 'all'>('all'); const [query, setQuery] = useState(''); const [draft, setDraft] = useState<Definition>();
  // FB-044：排序与筛选（作品库那一行搜索框旁边的面板）。只影响显示，刷新回默认，不写站点数据。
  const [sort, setSort] = useState<WorkSort | null>(null);
  const [workFilter, setWorkFilter] = useState<WorkFilter>(EMPTY_WORK_FILTER);
  const [filterOpen, setFilterOpen] = useState(false);
  const [tab, setTab] = useState<'properties' | 'effects'>('properties'); const [dirty, setDirty] = useState(false); const [saving, setSaving] = useState(false);
  // DEV-238 切换守卫只认属性页改动：图内改动切页不丢（切页只换编辑面，草稿在内存里），属性改动才需先保存。
  const [propertyDirty, setPropertyDirty] = useState(false);
  const [compileError, setCompileError] = useState(''); const [testOpen, setTestOpen] = useState(false); const [seed, setSeed] = useState(42); const [trace, setTrace] = useState<EffectTrace>();
  const [compileBlockId, setCompileBlockId] = useState<string>();
  const [saveLocation, setSaveLocation] = useState<EffectLocation>();
  const [testState, setTestState] = useState<GameState>(); const [cursor, setCursor] = useState(0); const [testSession, setTestSession] = useState<{ base: GameState; activation: Activation; answers: string[] }>();
  const [mapProfile, setMapProfile] = useState('4');
  const [sandbox, setSandbox] = useState<{ draft: Definition; scene: GameState }>();
  const [inlineId, setInlineId] = useState('');
  const [aiOpen,setAiOpen] = useState(false), [aiEpoch,setAiEpoch] = useState(0);
  const [batchAiOpen,setBatchAiOpen] = useState(false);
  const [aiUndo,setAiUndo] = useState<{ before:Definition; after:string }>();
  function applyAi(candidate:Definition, baseline:string) { if (!draft || aiFingerprint(draft) !== baseline) { notify(t('workshop.value_6.4')); return; } const next = structuredClone(candidate); setAiUndo({before:structuredClone(draft),after:aiFingerprint(next)}); setDraft(next); setDirty(true); setInlineId(''); setCompileError(''); setSaveLocation(undefined); setAiEpoch(v => v+1); notify(t('workshop.value_7.4')); }
  function undoAi() { if (!draft || !aiUndo || aiFingerprint(draft) !== aiUndo.after) { notify(t('workshop.value_8.4')); return; } setDraft(aiUndo.before); setDirty(true); setInlineId(''); setCompileError(''); setAiUndo(undefined); setAiEpoch(v=>v+1); }
  const [guideOpen, setGuideOpen] = useState(false);
  const [guideContext, setGuideContext] = useState<GraphGuideContext>();
  const [managing, setManaging] = useState(false);
  const [selection, setSelection] = useState<Set<string>>(new Set());
  const [managingBusy, setManagingBusy] = useState(false);
  // FB-088（真人 2026-11-23 10:41）：卡组预设的两处入口之一（另一处在概览页）。管理器自己读写站点数据，
  // 这里只负责开关——预设不是作品，不进作品库、不进 .ojpack，也就不跟着批量管理那套勾选走。
  const [deckPresetsOpen, setDeckPresetsOpen] = useState(false);
  const [inspection, setInspection] = useState<Inspection>();
  const [draftStatus, setDraftStatus] = useState('');
  const [watchedVariable, setWatchedVariable] = useState('');
  const [savedDrafts, setSavedDrafts] = useState<Definition[]>([]);
  useEffect(() => { void listGraphDrafts().then(setSavedDrafts).catch(() => {}); }, []);
  const editRequest = useRef(0);
  useEffect(() => {
    if (!draft || !dirty) return;
    setDraftStatus(t('workshop.value_9.4'));
    const timer = setTimeout(() => { void writeGraphDraft(draft).then(() => { setDraftStatus(t('workshop.s132')); setSavedDrafts(previous => [draft, ...previous.filter(d => d.id !== draft.id)]); }).catch(error => setDraftStatus(t('workshopx.9284', { p0: String(error) }))); }, 500);
    return () => clearTimeout(timer);
  }, [draft, dirty]);
  const pressWork = useInspectPress<HTMLButtonElement>();
  const editor = useRef<EditorHandle>(null); const importRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (initial) { setMapProfile(initial.kind === 'map' ? Object.keys(initial.spawns)[0] ?? '4' : '4'); setDraft({ ...structuredClone(initial), id: initial.id || newId(initial.kind), revision: initial.id ? initial.revision : 1 }); setInlineId(''); setDirty(!initial.id); setTab(faultBlockId?'effects':'properties'); } }, [initial,faultBlockId]);
  // FB-026：节点图是懒加载的，固定等 150ms 可能抓空（抓不到 ref 就等于点了「查看出错节点」什么也没选中）。
  // 改为重试到编辑器句柄出现为止。
  useEffect(()=>{if(faultBlockId&&tab==='effects'){let tries=0;const timer=setInterval(()=>{if(editor.current){clearInterval(timer);editor.current.highlight(faultBlockId);}},80);const stop=setTimeout(()=>clearInterval(timer),4000);return()=>{clearInterval(timer);clearTimeout(stop);};}},[faultBlockId,tab,draft?.id]);
  const [templates, setTemplates] = useState<SubgraphTemplate[]>([]);
  const [templateRename, setTemplateRename] = useState<{ id: string; displayName: string }>();
  const [renamingTemplate, setRenamingTemplate] = useState(false);
  // FB-142（真人 2026-12-15：「增加可以直接创建/编辑子图模板的功能」）：模板编辑面与「新建模板」选择。
  // 编辑＝打开与作品同一套节点图编辑面，保存＝同 ID 原地覆盖模板；引用过它的作品照旧用自己那份副本。
  // 开合状态不记，每次回工坊都回到库页。
  const [templateEdit, setTemplateEdit] = useState<{ template: SubgraphTemplate; dirty: boolean }>();
  const [templateSaving, setTemplateSaving] = useState(false);
  const [templateNew, setTemplateNew] = useState<{ kind: SubgraphTemplateKind; hook: Hook }>();
  const [templateFile, setTemplateFile] = useState<GraphFile>();
  useEffect(() => {
    let active = true;
    fetch('/api/subgraph-templates').then(response => {
      if (!response.ok) throw new Error(String(response.status));
      return response.json();
    }).then(value => { if (active) setTemplates(value); }).catch(() => { if (active) notify(t('subgraph.template_load_failed')); });
    return () => { active = false; };
  }, [notify]);
  const catalog = useMemo(() => toCatalog(library), [library]);
  // FB-054：卡内储备这个容器卡片与角色共用，派生清单只看这件作品带没带（判定收在 shared/inlineReserves.ts）。
  const inlineReserves = inlineReservesOf(draft);
  const inline = inlineReserves.find(reserve => reserve.id === inlineId);
  const activeDefinition = inline ?? draft;
  const testHooks = [...new Set(activeDefinition?.scripts.map(script => script.event))];
  const traceSite = trace?.error ? { definitionId: trace.graphDefinitionId, nodeId: trace.blockId } : trace?.steps[cursor]?.graph;
  const traceWork = traceSite?.definitionId ? catalog.subgraphs?.[traceSite.definitionId] : undefined;
  const selectedTestHook = testSession?.activation.hook;
  function edit(item: Definition) {
    const request = ++editRequest.current;
    setMapProfile(item.kind === 'map' ? Object.keys(item.spawns)[0] ?? '4' : '4');
    setDraft(structuredClone(item)); setInlineId(''); setDirty(false); setPropertyDirty(false); setTab('properties'); setCompileError(''); setSaveLocation(undefined); setTrace(undefined); setTestOpen(false); setDraftStatus('');
    void readGraphDraft(item.id).then(async saved => {
      if (request !== editRequest.current || !saved || saved.revision < item.revision) return;
      const hasSharedCalls = [saved, ...inlineReservesOf(saved)].some(work => sharedSubgraphDependencies(work.effectGraph).length);
      const recovered = hasSharedCalls ? (await migrateDraft(saved)).pack.definitions[0] : saved;
      if (request !== editRequest.current) return;
      setDraft(recovered); setDirty(true); setDraftStatus(t('workshop.value_10.3')); notify(t('workshop.value_11.2'));
    }).catch(error => { if (request === editRequest.current) setDraftStatus(error instanceof Error ? error.message : t('workshop.value_12')); });
  }
  function update(patch: Partial<Definition>) { if (draft?.locked) return; editRequest.current++; setDraft(d => d ? { ...d, ...patch } as Definition : d); setDirty(true); setPropertyDirty(true); }
  function create(kind: Exclude<ContentKind, 'subgraph'>) {
    // DEV-252（真人 2026-12-27）：新建主动效果的冷却单位默认「轮次」——只改新建那一档的默认值；
    // 现有作品各自存着显式的 cooldownUnit（schema 必填、别处没有第二份默认），不受影响。
    if (kind === 'active') edit({ id: newId('active'), kind: 'active', name: t('active.new'), description: '', author: defaultAuthorName(), revision: 1, scripts: [], effectGraph: defaultActiveGraph(newId('active')), activeType: 'normal', icon: '✦', level: 1, cost: 0, maxUses: 1, cooldownAmount: 1, cooldownUnit: 'round' } as Definition);
    else if (kind === 'reserve') edit(newReserve());
    else if (kind === 'global') edit({ ...newReserve(), id: newId('global'), kind: 'global', name: t('global.new'), unit: 'chapter' });
    else {
      // FB-071（真人 11-13 13:31）：新建地图不再复制那张 48 格环形图当起手（他原话「初始状态是一个庞大的环形地图」），
      // 换成 shared/sample.ts 里的 8 格小环（4–8 席出生点都已填好）；卡片 / 角色 / 储备仍从对应的内置那一件起步。
      const start = kind === 'map' ? starterMap() : samplePack().definitions.find(d => d.kind === kind)!;
      // 「创作者」那一栏不再一律填内置那份的名字：读「设置」里「作者名」那一组（没设置时照旧填默认名）。
      // 新建的四处入口都在这一条与上面的 newReserve()（卡片 / 角色 / 地图 / 储备效果、以及卡内储备）。
      edit({ ...structuredClone(start), id: newId(kind), name: t('workshopx.9285', { p0: kindLabels[kind] }), author: defaultAuthorName(), revision: 1 });
    }
    setDirty(true);
  }
  function selectPage(id: string) {
    setInlineId(id);
    setCompileError('');
    setSaveLocation(undefined);
    setTestOpen(false);
    setTestSession(undefined);
  }
  function addInlineReserve() {
    // 兜底：已有内层且未保存时弹窗提示先保存，OK／取消都留在当前页，先保存后再新建（切换那颗在 JSX 的 onChange 里同款）。
    // 第一次新建（还没有内层）不拦：新建作品本身就 dirty，拦住就永远建不出第一份内层。
    if (dirty && inlineReserves.length) { confirm(t('workshop.reserve_new_save_first')); return; }
    if (inlineReserves.length >= 16) return;
    const reserve = newReserve();
    update({ inlineReserves: [...inlineReserves, reserve] });
    selectPage(reserve.id);
  }
  function removeInlineReserve() {
    if (!inline || !confirm(t('workshopx.9244', { p0: inline.name }))) return;
    update({ inlineReserves: inlineReserves.filter(reserve => reserve.id !== inline.id) });
    selectPage('');
  }
  async function copyReserveLink(reserve: ReserveDefinition) {
    try { await writeClipboard(reserveLinkMarkup(reserve.name, reserve.id)); notify(t('workshop.value_13')); }
    catch { notify(reserveLinkMarkup(reserve.name, reserve.id)); }
  }
  // DEV-190：`onChange(patch, user)` 的第二个参数标明这份回写是不是作者的实际改动。挂载同步
  // （旧语句迁移、签名同步）只把草稿同步到最新形态，不标「未保存」也不触发草稿自动保存；
  // 打开效果节点界面本身不再算「进行了编辑」。
  function updateEffectPage(patch: Partial<Definition>, user = true) {
    editRequest.current++;
    setSaveLocation(undefined);
    setDraft(previous => {
      if (!previous) return previous;
      return patchEffectPage(previous, patch);
    });
    if (user) setDirty(true);
  }
  function patchEffectPage(previous: Definition, patch: Partial<Definition>) {
    const next = !inline ? { ...previous, ...patch } as Definition : supportsInlineReserves(previous)
      ? { ...previous, inlineReserves: previous.inlineReserves?.map(reserve => reserve.id === inline.id ? { ...reserve, ...patch } as ReserveDefinition : reserve) } : previous;
    return patch.effectGraph ? synchronizeCardLibrary(next, patch.effectGraph) : next;
  }
  function validateSnapshot(document: EffectGraphDocument) {
    if (!draft || !inlineReserves.length) return;
    const candidate = patchEffectPage(draft, { effectGraph: document });
    const previous = new Map([draft, ...inlineReserves].map(page => [page.id, page]));
    const errors = (page: Definition) => compileEffectGraph(migrateLegacyEffects(page).document, page).diagnostics.filter(issue => issue.severity === 'error');
    for (const page of [candidate, ...inlineReservesOf(candidate)]) {
      const before = previous.get(page.id);
      if (page.id === activeDefinition?.id || !before) continue;
      const known = new Set(errors(before).map(issue => JSON.stringify(issue)));
      const newIssue = errors(page).find(issue => !known.has(JSON.stringify(issue)));
      if (newIssue) throw new Error(t('subgraph.snapshot_affects_page', { name: page.name, message: newIssue.message }));
    }
  }
  async function saveTemplates(items: SubgraphTemplate[]) {
    const copies = items.map(template => ({ ...template, id: newId('template') }));
    setTemplates(await updateSubgraphTemplates('POST', copies));
    notify(t('subgraph.templates_saved', { count: copies.length }));
  }
  async function importTemplateFile(file: File) {
    try { setTemplateFile(await readGraphFile(file)); }
    catch (error) { notify(error instanceof Error ? error.message : String(error)); }
  }
  async function deleteTemplate(template: SubgraphTemplate) {
    if (!confirm(t('subgraph.template_delete_confirm', { name: templateDisplayName(template) }))) return;
    try { setTemplates(await updateSubgraphTemplates('DELETE', { id: template.id })); }
    catch (error) { notify(error instanceof Error ? error.message : String(error)); }
  }

  async function renameTemplate() {
    if (!templateRename || renamingTemplate) return;
    setRenamingTemplate(true);
    try {
      setTemplates(await updateSubgraphTemplates('PATCH', templateRename));
      setTemplateRename(undefined);
    } catch (error) { notify(error instanceof Error ? error.message : String(error)); }
    finally { setRenamingTemplate(false); }
  }

  // FB-142：直接新建一颗模板——先落库（中途放弃编辑也不丢），再打开编辑面。
  async function createTemplate() {
    if (!templateNew) return;
    try {
      const template = newSubgraphTemplate(templateNew.kind, templateNew.kind === 'event' ? templateNew.hook : undefined);
      const saved = await updateSubgraphTemplates('POST', [template]);
      setTemplates(saved);
      setTemplateNew(undefined);
      setTemplateEdit({ template: saved.find(item => item.id === template.id) ?? template, dirty: false });
    } catch (error) { notify(error instanceof Error ? error.message : String(error)); }
  }

  // FB-142：模板编辑面保存——同 ID 原地覆盖（服务端按 ID 合并）；引用过它的作品照旧用副本，不跟着变。
  async function saveTemplateEdit() {
    if (!templateEdit || templateSaving) return;
    setTemplateSaving(true);
    try {
      const current = templateEdit.template;
      setTemplates(await updateSubgraphTemplates('POST', [{ ...current, entryGraphId: current.entryGraphId, document: current.document }]));
      setTemplateEdit(previous => previous ? { ...previous, dirty: false } : previous);
      notify(t('subgraph.template_saved', { name: templateDisplayName(current) }));
    } catch (error) { notify(error instanceof Error ? error.message : String(error)); }
    finally { setTemplateSaving(false); }
  }

  async function migrateDraft(definition: Definition) {
    const response = await fetch('/api/subgraph-templates');
    if (!response.ok) throw new Error(t('subgraph.template_load_failed'));
    return migrateSubgraphWorks({ format: 'orange-forge', version: CONTENT_VERSION, name: definition.name, definitions: [definition] }, legacyTemplateCatalog(await response.json()));
  }

  async function recoverTemplateDraft(definition: Definition) {
    try {
      const { templates: recovered } = await migrateDraft(definition);
      if (!recovered.length) throw new Error(t('subgraph.locked', { name: definition.name }));
      setTemplates(await updateSubgraphTemplates('POST', recovered));
      await writeGraphDraft(undefined, definition.id);
      setSavedDrafts(previous => previous.filter(draft => draft.id !== definition.id));
      notify(t('subgraph.template_saved', { name: definition.name }));
    } catch (error) { notify(error instanceof Error ? error.message : String(error)); }
  }

  async function save() {
    if (!draft) return;
    setSaveLocation(undefined);
    if (compileError) {
      if (compileBlockId) {
        setTab('effects');
        setSaveLocation({ definitionId: activeDefinition?.id, blockId: compileBlockId });
      }
      notify(compileError);
      return;
    }
    setSaving(true);
    try {
      const existing = library.definitions.find(d => d.id === draft.id);
      const item = { ...draft, revision: existing ? existing.revision + 1 : draft.revision };
      const pack: ContentPack = { format: 'orange-forge', version: CONTENT_VERSION, name: item.name, definitions: [item] };
      const validated = validatePack(pack); mergePack(catalog, validated, true); await savePack(validated); setDraft(validated.definitions[0]); setDirty(false); setPropertyDirty(false); await writeGraphDraft(undefined, item.id); setSavedDrafts(previous => previous.filter(d => d.id !== item.id)); setDraftStatus(t('workshop.value_14')); notify(t('workshop.value_15'));
    } catch (error) {
      if (error instanceof EffectLocationError) {
        const owner = error.location.definitionId;
        if (owner && (owner === draft.id || inlineReserves.some(reserve => reserve.id === owner))) {
          selectPage(owner === draft.id ? '' : owner);
          setTab('effects');
          setSaveLocation(error.location);
        }
      }
      // FB-097 追加（dev 2026-11-23 18:24：「弹出的提示过于冗长。推荐错误提示里仅弹错误信息，另外弹一条提示显示修复操作」）：
      // 出生点那一类拦下来的错带着一句「怎么修」（`ValidationNoticeError.fix`），这里把它从错误那句里摘出来，
      // 分两条提示给：第一条只有「『某图』6 人局的出生点还差 1 席没点（第 4 席）。」，第二条是「怎么补」。
      const fix = error instanceof ValidationNoticeError ? error.fix : undefined;
      notify(error instanceof Error ? error.message : t('workshop.value_16'), fix);
    } finally { setSaving(false); }
  }
  // FB-040：两条导出路径都先把包交到确认弹窗，由弹窗决定 encrypt 的真假；这里负责真正下载。
  async function exportPack(pack: ContentPack, name: string, encrypt: boolean) {
    try {
      if (!encrypt) { download(encodePack(pack), name); return true; }
      const passphrase = storedPassphrase();
      if (!passphrase) { notify(t('workshop.value_17')); openSettings(); return false; }
      download(encodePack({ ...pack, lock: await createPackLock(passphrase) }), name.replace(/\.ojpack$/, t('workshop.value_18')));
      return true;
    } catch (error) { notify(error instanceof Error ? error.message : t('workshop.value_19')); return false; }
  }
  function offerExport(pack: ContentPack, name: string, skipped: number, done = '') {
    setPendingExport({ pack, name, skipped, done, hasPassphrase: !!storedPassphrase() });
  }
  async function finishExport(encrypt: boolean) {
    const pending = pendingExport;
    if (!pending) return;
    setPendingExport(undefined);
    if (await exportPack(pending.pack, pending.name, encrypt) && pending.done) notify(pending.done);
  }
  async function applyImport(pack: ContentPack, message: string) {
    // FB-077（真人 2026-11-13 22:14：旧字段「自动丢弃（导入提示里写一句它被去掉了）」）：
    // 玩家角色身上那条「开局星星」在 validatePack 里就被丢掉了，这里只负责把作品名报出来，
    // 不让数据静默变化。检查是只读的（validatePack 不改传进来的对象），所以放在保存前后都一样。
    const dropped = droppedPlayerStartStars(pack);
    await savePack(pack);
    notify(dropped.length ? `${message}${t('workshop.import_dropped_start_stars', { p0: dropped.join('、') })}` : message);
  }
  async function candidateList(pack: ContentPack, file: string, readonly: boolean): Promise<WorkPickerEntry[]> {
    const migrated = migrateSubgraphWorks(pack);
    if (!migrated.pack.definitions.length && migrated.templates.length) {
      setTemplates(await updateSubgraphTemplates('POST', migrated.templates));
      notify(t('subgraph.template_imported', { count: migrated.templates.length }));
    }
    pack = migrated.pack;
    const marks = new Map(library.definitions.map(item => [item.id, item.revision]));
    // 只有一项作品的包保留整包原样：这样单文件导入仍按那份包的名字入库，与 FB-040 之前的行为一字不差。
    const whole = pack.definitions.length === 1;
    return pack.definitions.map(definition => ({
      definition,
      note: file,
      readonly,
      whole,
      // 库里已有同 ID 作品 → 这一项会覆盖它（面板据此标出来，并默认不勾）。
      revision: marks.get(definition.id),
    }));
  }
  // FB-042：只有 1 项作品时不拦（保持 FB-040 那条单作品导入的老流程），2 项及以上才弹勾选面板。
  async function applyImportCandidates(candidates: WorkPickerEntry[], message = '') {
    if (candidates.length > 1) { setImportCandidates(candidates); return; }
    const [only] = candidates;
    if (!only) { notify(t('workshop.value_20')); return; }
    const name = only.definition.name;
    await applyImport({ format: 'orange-forge', version: CONTENT_VERSION, name, definitions: [only.definition] },
      message || (only.readonly
        ? t('workshopx.9245', { p0: name })
        : t('workshopx.9246', { p0: name })));
  }
  // FB-042：「导入内容包」现在可一次选多份。带原作者密码的包照旧先走解锁面板，
  // 解出来（或只读导入）的作品同样进这份候选清单；解不开的包逐个报错，其余照常继续。
  async function importFiles(files?: FileList) {
    const chosen = [...(files ?? [])];
    if (!chosen.length) return;
    const candidates: WorkPickerEntry[] = [];
    let failure = '';
    for (const file of chosen) {
      try {
        const pack = decodePack(new Uint8Array(await file.arrayBuffer()));
        if (pack.lock) { setPendingImport({ pack, file: file.name }); setLockPassword(''); setLockError(''); continue; }
        candidates.push(...await candidateList(pack, file.name, false));
      } catch (error) { failure = error instanceof Error ? error.message : t('workshop.value_21'); }
    }
    if (importRef.current) importRef.current.value = '';
    if (failure) notify(failure);
    if (candidates.length === 1 && candidates[0].whole) {
      // 一份文件、一件作品：走原来的整包导入（包名照旧，只有多项时才改用作品名）。
      const pack = { format: 'orange-forge' as const, version: CONTENT_VERSION, name: candidates[0].definition.name, definitions: [candidates[0].definition] };
      await applyImport(pack, t('workshopx.9246', { p0: pack.name }));
      return;
    }
    if (candidates.length) await applyImportCandidates(mergeImportCandidates(candidates));
  }
  async function confirmImportLock(readonly: boolean) {
    const pending = pendingImport;
    if (!pending?.pack.lock) return;
    const { pack, file } = pending;
    const lock = pack.lock;
    if (!lock) return;
    const message = readonly
      ? t('workshopx.9247', { p0: pack.name, p1: pack.definitions.length })
      : t('workshopx.9248', { p0: pack.name, p1: pack.definitions.length });
    if (!readonly) {
      if (!lockPassword.trim()) { setLockError(t('workshop.value_22')); return; }
      if (!await verifyPackLock(lock, lockPassword)) { setLockError(t('workshop.value_23')); return; }
    }
    const unlocked = readonly ? readOnlyImport(pack) : unlockedImport(pack);
    setPendingImport(undefined); setLockPassword(''); setLockError('');
    // FB-042：密码包解出来的作品也要能挑，不再整批直接落库（只有一项时仍是老的一步导入）。
    try {
      const merged = mergeImportCandidates(await candidateList(unlocked, file, readonly));
      if (merged.length > 1) setImportCandidates(merged);
      else if (merged.length) await applyImportCandidates(merged, message);
      else if (readonly) notify(t('workshop.value_20'));
    } catch (error) { notify(error instanceof Error ? error.message : String(error)); }
  }
  // FB-042：面板确认 → 把选中的作品合成一个包一次性入库（服务端 mergePack 按 id 覆盖）。
  async function confirmImportSelection(definitions: Definition[], summary: WorkPickerSummary) {
    const candidates = importCandidates ?? [];
    setImportCandidates(undefined);
    const pack = { format: 'orange-forge' as const, version: CONTENT_VERSION, name: t('workshopx.9249', { p0: summary.total }), definitions };
    const skipped = candidates.length - summary.total;
    const parts = [t('workshopx.9250', { p0: summary.total })];
    if (summary.overwritten) parts.push(t('workshopx.9251', { p0: summary.overwritten }));
    if (summary.readonly) parts.push(t('workshopx.9252', { p0: summary.readonly }));
    if (skipped > 0) parts.push(t('workshopx.9253', { p0: skipped }));
    await applyImport(pack, `${parts.join('，')}。`);
  }
  async function imageFile(file?: File) {
    if (!file || !draft) return;
    if (!['image/png','image/jpeg','image/webp','image/gif'].includes(file.type) || file.size > 16 * 1024 * 1024) { notify(t('workshop.value_24')); return; }
    try {
      const bitmap = await createImageBitmap(file); const max = draft.kind === 'map' ? 512 : 256;
      const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height)); const canvas = document.createElement('canvas');
      const width = Math.max(1, Math.round(bitmap.width * scale));
      const height = Math.max(1, Math.round(bitmap.height * scale));
      const square = draft.kind === 'card' || draft.kind === 'character';
      canvas.width = square ? Math.max(width, height) : width;
      canvas.height = square ? canvas.width : height;
      canvas.getContext('2d')!.drawImage(bitmap, Math.floor((canvas.width - width) / 2), Math.floor((canvas.height - height) / 2), width, height);
      bitmap.close();
      let image = canvas.toDataURL('image/webp', .6); if (image.length > 90_000) image = canvas.toDataURL('image/webp', .3);
      if (image.length > 100_000) throw new Error(t('workshop.value_25')); update({ image });
      notify(t('workshopx.9254', { p0: canvas.width, p1: canvas.height, p2: (image.length * .75 / 1024).toFixed(1), p3: (file.size/1024).toFixed(0) }));
    } catch (error) { notify(error instanceof Error ? error.message : t('workshop.value_26')); }
  }
  function openSandbox() {
    if (!draft || !activeDefinition || draft.kind === 'subgraph' || compileError) return;
    try {
      const pack = validatePack({ format: 'orange-forge', version: CONTENT_VERSION, name: draft.name, definitions: [draft] });
      const merged = mergePack(catalog, pack, true);
      const map = draft.kind === 'map' ? merged.maps[draft.id] : Object.values(merged.maps)[0];
      setSandbox({ draft: activeDefinition, scene: initialScene(merged, activeDefinition, map.id, Number(draft.kind === 'map' && Object.hasOwn(map.spawns, mapProfile) ? mapProfile : Object.keys(map.spawns)[0])) });
    } catch (error) { notify((error as Error).message); }
  }
  function test(hook?: Hook) {
    if (!draft || !activeDefinition || draft.kind === 'subgraph' || compileError) { notify(compileError || t('workshop.value_27')); return; }
    const event = hook && testHooks.includes(hook) ? hook : testHooks[0];
    if (!event) { notify(t('workshop.value_28')); return; }
    try {
      const pack: ContentPack = { format: 'orange-forge', version: 1, name: t('workshop.value_29'), definitions: [draft] };
      const merged = mergePack(catalog, validatePack(pack), true); const clean = structuredClone(merged);
      for (const d of definitions(clean)) d.scripts = [];
      const character = Object.values(clean.characters).find(c => c.role === 'player')!;
      const mapId = draft.kind === 'map' ? draft.id : Object.keys(clean.maps)[0];
      const seats = Math.min(...Object.keys(clean.maps[mapId].spawns).map(Number));
      const deck = defaultDeck(clean);
      const setups = Array.from({ length: seats }, (_, index) => ({
        id: index === 0 ? 'test-self' : `cpu-${index + 1}`, name: index === 0 ? t('workshop.value_30') : `CPU ${index + 1}`,
        characterId: index === 0 && draft.kind === 'character' && draft.role === 'player' ? draft.id : character.id,
        deck, cpu: index !== 0,
      }));
      const base = createGame(clean, mapId, setups, seed, 'workshop-test');
      base.catalog = merged; base.pending = undefined; base.tasks = []; base.players[0].hp = Math.max(1, asNumber(base.players[0].hp) - 2); base.players[0].stars = 100;
      const other = base.players[1].id;
      const self = activeDefinition.kind === 'character' && activeDefinition.role !== 'player'
        ? base.npcs.find(npc => npc.characterId === activeDefinition.id)?.id ?? 'test-opponent' : 'test-self';
      if (self === 'test-opponent' && activeDefinition.kind === 'character') {
        base.npcs.push({ id: self, characterId: activeDefinition.id, hp: activeDefinition.hp, stars: activeDefinition.stars ?? 0, boss: activeDefinition.role === 'boss', statuses: [], defeats: 0 });
      }
      if (event === 'beforeBattle' || event === 'afterBattle' || (event === 'onPlay' && activeDefinition.kind === 'card' && activeDefinition.cardType === 'battle')) {
        base.battle = { attacker: self, defender: other, choices: {}, revealed: false, strike: 0 };
      }
      if (activeDefinition.scripts.find(script => script.event === event)?.turnScope === 'others') base.turn = 1;
      const activation: Activation = { sourceId: activeDefinition.id, hook: event, context: context(base, self, other) };
      if (event === 'onPlay' && activeDefinition.kind === 'card') {
        activation.cardUid = uid(base, 'test-card');
        if (activeDefinition.cardType === 'trap') {
          activation.context.panel = base.players[1].position;
          activation.context.event = { eventActor: self, eventTarget: other };
        }
        // FB-143：场地卡试跑 onPlay 要模拟「使用场地卡」——把这张实例放进手牌并展开场地
        // （即使没有 onPlay 效果也展开；引擎激活路径会移出手牌、替换旧场地并走音乐回退链）。
        if (activeDefinition.cardType === 'field') {
          const instance: CardInstance = { uid: activation.cardUid, definitionId: activeDefinition.id, generated: true };
          base.players[0].hand.push(instance);
          activation.discard = true;
          activation.place = 'field';
        }
      }
      // DEV-75（真人 11-19 02:18）：「获得此卡时」天生绑着这一张实例（引擎派发时按实例 ID 筛，见 engine/effects.ts 的 listeners），
      // 而这套试跑原先只给 onPlay 造实例——不补一张，图上那颗「设置手牌标记」当场报「卡片记录只能绑定到卡片实例」，
      // 作者连自己的标记都试不出来。这里塞一张这张卡的在手实例，并把事件参数按真的进手那一刻那样填上。
      if (event === 'onAcquire' && activeDefinition.kind === 'card') {
        const instance: CardInstance = { uid: uid(base, 'test-card'), definitionId: activeDefinition.id, generated: true };
        base.players[0].hand.push(instance);
        activation.cardUid = instance.uid;
        activation.context.event = { ...activation.context.event, eventCard: activeDefinition.id, eventCardUid: instance.uid, eventMethod: 'draw' };
      }
      if (event === 'afterBattle') delete base.battle;
      if ((activeDefinition.kind === 'reserve' || activeDefinition.kind === 'global')) {
        grantReserve(base, activeDefinition, self, 3, 1);
        activation.context.reserveInstanceId = base.reserves![0].id;
      }
      const session = { base, activation, answers: [] as string[] };
      if (tab !== 'effects') setInlineId('');
      setTestSession(session); runTest(session); setTestOpen(true); setTab('effects');
    } catch (error) { notify(error instanceof Error ? error.message : t('workshop.value_31')); }
  }
  function runTest(session: NonNullable<typeof testSession>) { const result = executeEffect(session.base, session.activation, session.answers, true); setTrace(result.trace); setTestState(result.state); setCursor(0); editor.current?.highlight(result.trace.error ? result.trace.blockId : result.trace.steps[0]?.blockId); }
  function testAnswer(value: string) { if (!testSession) return; const next = { ...testSession, answers: [...testSession.answers, value] }; setTestSession(next); runTest(next); }
  function step(next: number) { if (!trace) return; const index = Math.max(0, Math.min(trace.steps.length - 1, next)); setCursor(index); editor.current?.highlight(trace.steps[index]?.blockId); }
  function stepOver() {
    if (!trace) return;
    const depth = trace.steps[cursor]?.graph?.callPath.length ?? 0;
    let next = cursor + 1;
    while (next < trace.steps.length - 1 && (trace.steps[next]?.graph?.callPath.length ?? depth) > depth) next++;
    step(next);
  }
  const searched = library.definitions.filter(d => (filter === 'all' || d.kind === filter) && `${d.name} ${d.description} ${d.author} ${(d.tags ?? []).join(' ')}`.toLowerCase().includes(query.toLowerCase()));
  // FB-044：排序与筛选接在同一行搜索框旁边，与标签页、搜索框叠加生效；
  // 可筛条件（出现过哪些等级 / 星星 / 标签）从「当前标签页 + 搜索框」那份结果里现采，
  // 不跟着已生效的筛选条件收缩——否则勾上一个条件后别的条件就整组消失（或变成点不动的灰勾）。
  const filterOptions = collectWorkFilterOptions(searched);
  const filtered = sortWorks(searched.filter(item => matchesWorkFilter(item, workFilter)), sort);
  const filterConditionCount = workFilterConditionCount(sort, workFilter);
  const selectedWorks = library.definitions.filter(item => selection.has(item.id));
  const allVisibleSelected = filtered.length > 0 && filtered.every(item => selection.has(item.id));
  // DEV-188：导入面板标题后那句说明里的内容包个数与名单，与旧 ImportPicker 同一口径现算。
  const importPacks = importCandidates ? [...new Set(importCandidates.map(entry => entry.note ?? ''))] : [];
  // DEV-188：「查找作品 ID」的候选池——与旧 ReferenceBrowser 同一口径：全部作品（当前草稿按活体列一次），
  // 外加卡片与角色名下的卡内储备（带所属作品注记）。窗口在这个落点只给复制操作，不勾选不确认。
  const referenceEntries: WorkPickerEntry[] = useMemo(() => {
    if (!draft) return [];
    const others = <T extends Definition>(list: T[]) => list.filter(item => item.id !== draft.id);
    const cards = [...others(Object.values(catalog.cards)), ...(draft.kind === 'card' ? [draft] : [])];
    const reserves = [...others(Object.values(catalog.reserves ?? {})), ...((draft.kind === 'reserve' || draft.kind === 'global') ? [draft] : [])];
    const characters = [...others(Object.values(catalog.characters)), ...(draft.kind === 'character' ? [draft] : [])];
    const maps = [...others(Object.values(catalog.maps)), ...(draft.kind === 'map' ? [draft] : [])];
    const subgraphs = [...others(Object.values(catalog.subgraphs ?? {})), ...(draft.kind === 'subgraph' ? [draft] : [])];
    return [
      ...subgraphs.map(definition => ({ definition })),
      ...cards.map(definition => ({ definition })),
      ...characters.map(definition => ({ definition })),
      ...maps.map(definition => ({ definition })),
      ...reserves.map(definition => ({ definition })),
      ...cards.flatMap(owner => (owner.inlineReserves ?? []).map(item => ({ definition: item, note: owner.name, kindLabel: t('workshop.s234') }))),
      ...characters.flatMap(owner => (owner.inlineReserves ?? []).map(item => ({ definition: item, note: owner.name, kindLabel: t('workshop.s234') }))),
    ];
  }, [catalog, draft]);
  function toggleSelection(ids: string[], selected: boolean) {
    setSelection(previous => {
      const next = new Set(previous);
      for (const id of ids) { if (selected) next.add(id); else next.delete(id); }
      return next;
    });
  }
  async function manageWorks(action: 'copy' | 'delete') {
    if (!selectedWorks.length || managingBusy) return;
    const count = selectedWorks.length;
    if (action === 'delete' && !confirm(t('workshopx.9297', { p0: count, p1: selectedWorks.slice(0, 8).map(item => item.name).join('、'), p2: count > 8 ? '…' : '' }))) return;
    setManagingBusy(true);
    try {
      if (action === 'copy') {
        // FB-040：只读作品不能被复制。
        const copies = withoutReadOnly(selectedWorks).kept;
        if (!copies.length) { notify(t('workshop.value_32')); setSelection(new Set()); setManagingBusy(false); return; }
        await savePack({ format: 'orange-forge', version: CONTENT_VERSION, name: t('workshop.value_33'), definitions: copyDefinitions(copies) });
      } else {
        await deleteWorks(selectedWorks.map(item => item.id));
      }
      setSelection(new Set());
      notify(t('workshopx.9300', { p0: action === 'copy' ? t('workshopx.9298') : t('workshopx.9299'), p1: count }));
    } catch (error) { notify(error instanceof Error ? error.message : t('workshop.value_0.4')); }
    finally { setManagingBusy(false); }
  }
  // 动态费用（真人 2026-11-19 复验改的口：「改为始终可以勾选动态费用。在采用动态费用时自动添加一个已经
  // 设置好参数和输出的子图」「不再能够主动选择计算子图作为费用，而是将这个功能与这个初始准备好参数的子图绑定」）。
  // 勾选框始终可勾：勾上时若这张作品还没有那张专属的「费用计算」子图（没生成过，或被整图快照替换换掉了、
  // 改成了别的种类），当场生成一张并绑上——三个入参端口与那个数值输出都备好、默认还把「卡面费用」接到输出上，
  // 所以费用不会在勾上的那一刻突变。关掉只写 `dynamicCost: false`：那张图与它的 ID 都留在作品里
  // （工坊的图列表把它藏起来），再勾上用的还是同一张，作者在里面写好的算法不丢。
  function toggleDynamicCost(on: boolean) {
    if (!draft || draft.kind !== 'card') return;
    update(dynamicCostPatch(draft, on));
  }
  const propertyForm = draft && <section className="panel property-form"><div className="section-heading"><h2>{t('workshop.jsx.133')}</h2></div><label>{t('workshop.jsx.134')}<input value={draft.name} maxLength={80} onChange={e => update({ name: e.target.value })} /></label><label><HelpLabel label={t('workshop.name_ruby')} tip={t('workshop.name_ruby_hint')} /><input value={draft.nameRuby ?? ''} maxLength={80} onChange={e => update({ nameRuby: e.target.value || undefined })} /></label><label>{t('workshop.jsx.135')}<input value={draft.author} maxLength={80} onChange={e => update({ author: e.target.value })} /></label><label><HelpLabel label={t('workshop.jsx.136')} tip={descriptionHint} /><textarea rows={3} value={draft.description} maxLength={2000} onChange={e => update({ description: e.target.value })} /></label>
    <label>{t('workshop.flavor_text')}<textarea rows={3} value={draft.flavorText ?? ''} maxLength={2000} onChange={e => update({ flavorText: e.target.value || undefined })} /></label>{tab === 'properties' && <MusicEditor key={draft.id} music={'music' in draft ? draft.music : undefined} readonly={draft.locked} change={music => update({ music } as Partial<typeof draft>)} />}<TagEditor tags={draft.tags ?? []} onChange={tags => update({ tags })} hint={t('workshop.jsx.196')} />
      {draft.kind === 'active' && <><div className="form-columns"><label>{t('active.type')}<select value={draft.activeType} onChange={e => update({ activeType: e.target.value as 'normal' })}><option value="normal">{t('active.normal')}</option><option value="battle">{t('active.battle')}</option></select></label><label>{t('active.icon')}<input value={draft.icon ?? ''} maxLength={4} onChange={e => update({ icon: e.target.value })} /></label><NumberField label={t('workshop.label')} value={draft.cost} min={0} max={1000000} onChange={cost => update({ cost })} /><NumberField label={t('workshop.label.2')} value={draft.level} min={1} max={5} onChange={level => update({ level })} /></div><div className="form-columns character-attributes"><ActiveAmountField label={t('active.max_uses')} value={draft.maxUses} onChange={v => update({ maxUses: v })} /><ActiveAmountField label={t('active.cooldown')} value={draft.cooldownAmount} onChange={v => update({ cooldownAmount: v })} /><label>{t('active.cooldown_unit')}<select value={draft.cooldownUnit} onChange={e => update({ cooldownUnit: e.target.value as 'turn' })}><option value="turn">{t('active.turn')}</option><option value="round">{t('active.round')}</option></select></label></div></>}
      {(draft.kind === 'character' || (draft.kind === 'card' && draft.cardType === 'gift')) && <WorkPickerField label={t('active.attach')} mode="multi" entries={Object.values(catalog.actives ?? {}).map(a => ({ definition: a }))} catalog={catalog} value={draft.activeIds ?? []} onChange={ids => update({ activeIds: ids.slice(0, 3) })} placeholder={t('active.attach_hint')} allowClear />}
      {draft.kind === 'card' && <><div className="form-columns"><label>{t('workshop.text_1')}<select value={draft.cardType} onChange={e => update({ cardType: e.target.value as 'boost' })}>{Object.keys(CARD_LABELS).map(id => <option key={id} value={id}>{cardTypeLabel({ cardType: id as keyof typeof CARD_LABELS, hyper: draft.hyper, starter: draft.starter })}</option>)}</select></label><NumberField label={t('workshop.label')} hint={t('workshop.cost.base_hint')} value={draft.cost} min={0} max={1000000} onChange={cost => update({ cost })} /><NumberField label={t('workshop.label.2')} value={draft.level} min={1} max={5} onChange={level => update({ level })} /><NumberField label={t('workshop.label.3')} value={draft.maxCopies} min={0} max={10} onChange={maxCopies => update({ maxCopies })} /></div><label className="checkbox-label"><input type="checkbox" checked={draft.hyper} onChange={e => update({ hyper: e.target.checked, maxCopies: e.target.checked ? 0 : 3, starter: e.target.checked ? false : draft.starter })} />{t('workshop.jsx.142')}</label>
      {/* DEV-205（真人 2026-12-15）：「起步卡」勾选框——与 Hyper 互斥（勾上这颗就清掉 Hyper 那颗，
          反之亦然，内容校验也挡着两者同时为真）。起步卡占独立起步槽（每副只能投 1 张）、开局必进
          起手手牌、弃牌即移除；携带上限写 0（它不进普通构筑池），与 Hyper 那颗同一联动。 */}
      <label className="checkbox-label"><input type="checkbox" checked={!!draft.starter} onChange={e => update(e.target.checked ? { starter: true, hyper: false, maxCopies: 0 } : { starter: false, maxCopies: 3 })} />{t('workshop.starter')}<HelpTip text={t('workshop.starter_hint')} /></label><label className="checkbox-label"><input type="checkbox" checked={!!draft.battleUsable} onChange={e => update({ battleUsable: e.target.checked || undefined })} />{t('workshop.battle_usable')}<HelpTip text={t('workshop.battle_usable_hint')} /></label>
        {/* 动态费用（真人 2026-11-19 复验改的口）：主勾选框只有这一颗，不给挑图。
            勾上＝沿用已有那张专属「费用计算」子图，没有就当场生成一张（参数与输出都备好）；
            关掉＝只把那张图藏起来，图本体与绑定都留在作品里。图本体在「效果图」标签里编。 */}
        <label className="checkbox-label"><input type="checkbox" checked={!!draft.dynamicCost} onChange={e => toggleDynamicCost(e.target.checked)} />{t('workshop.cost.dynamic')}<HelpTip text={draft.dynamicCost ? t('workshop.cost.dynamic_hint') : hasCostGraph(draft) ? t('workshop.cost.hidden_hint') : t('workshop.cost.off_hint')} /></label>
        {/* FB-148（真人 2026-12-21）：动态费用的「显示数字」子设置——只在「费用来自动态计算」勾上时出现；
            关掉那一条这颗收起，但勾的值留在作品里（不生效，再勾上动态费用时它还在）。 */}
        {draft.dynamicCost && <label className="checkbox-label"><input type="checkbox" checked={!!draft.costShowNumber} onChange={e => update({ costShowNumber: e.target.checked || undefined })} />{t('workshop.cost.show_number')}<HelpTip text={t('workshop.cost.show_number_hint')} /></label>}
        </>}
      {draft.kind === 'global' && <HelpTip text={t('global.help')} />}{(draft.kind === 'reserve' || draft.kind === 'global') && <div className="form-columns">
        <label>{t('workshop.text_2')}<select value={draft.stacking} onChange={event => update({ stacking: event.target.value as ReserveDefinition['stacking'] })}><option value="cross">{t('workshop.text_3')}</option><option value="stack">{t('workshop.text_4')}</option></select></label>
        <label>{t('workshop.text_5')}<select value={draft.unit} onChange={event => update({ unit: event.target.value as DurationUnit })}>{Object.entries(DURATION_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
      </div>}
      {draft.kind === 'character' && <><label>{t('workshop.text_6')}<select value={draft.role} onChange={e => update({ role: e.target.value as 'player' })}><option value="player">{t('workshop.text_7')}</option><option value="wild">{t('workshop.text_8')}</option><option value="boss">Boss</option><option value="follower">{t('common.character_role.follower')}</option></select></label><div className="form-columns character-attributes">{(['hp','handKeep','cardUses','atk','def','evd','rec','stars'] as const).filter(key => key !== 'stars' || draft.role === 'wild' || draft.role === 'boss').map(key => key === 'hp' || key === 'stars' || key === 'handKeep' || key === 'cardUses' ? <NumberField key={key} label={key === 'stars' ? t('workshop.s143') : STAT_LABELS[key]} hint={key === 'stars' ? t('workshop.character.start_stars_hint') : key === 'cardUses' ? t('workshop.s144') : key === 'handKeep' ? t('workshop.s145') : undefined} value={key === 'stars' ? draft.stars ?? 0 : draft[key]} min={key === 'hp' || key === 'handKeep' || key === 'cardUses' ? 1 : 0} max={key === 'handKeep' ? 256 : key === 'cardUses' ? 64 : 1000000} onChange={value => update({ [key]: value })} /> : <CharacterAttributeField key={key} label={STAT_LABELS[key]} value={draft[key]} min={key === 'rec' ? 1 : -1000000} onChange={value => update({ [key]: value })} />)}</div>{(draft.role === 'player' || draft.role === 'follower') && <WorkPickerField label={t('workshop.text_9')} mode="single" entries={Object.values(catalog.cards).filter(c => c.hyper).map(c => ({ definition: c }))} catalog={catalog} value={draft.hyperId ?? null} onChange={ids => update({ hyperId: ids[0] ?? '' })} placeholder={t('workshop.text_10')} allowClear />}</>}
      {draft.kind === 'map' && <><WorkPickerField label={t('workshop.text_11')} mode="multi" entries={Object.values(catalog.characters).filter(c => c.role === 'wild').map(c => ({ definition: c }))} catalog={catalog} value={draft.wildIds} onChange={ids => update({ wildIds: ids })} /><WorkPickerField label="Boss" mode="single" entries={Object.values(catalog.characters).filter(c => c.role === 'boss').map(c => ({ definition: c }))} catalog={catalog} value={draft.bossId || null} onChange={ids => update({ bossId: ids[0] ?? '' })} allowClear /><div className="section-heading"><h3>{t('workshop.text_12')}</h3></div><div className="event-checkboxes">{Object.entries(FIELD_LABELS).map(([id, name]) => <label className="checkbox-label" key={id}><input type="checkbox" checked={draft.events.includes(id as FieldEvent)} onChange={e => update({ events: e.target.checked ? [...draft.events, id as FieldEvent] : draft.events.filter(v => v !== id) })} />{name}</label>)}</div>{draft.events.includes('mineLayer') && <WorkPickerField label={t('workshop.text_13')} mode="single" entries={Object.values(catalog.cards).filter(c => c.cardType === 'trap').map(c => ({ definition: c }))} catalog={catalog} value={draft.mineCardId ?? null} onChange={ids => update({ mineCardId: ids[0] ?? '' })} placeholder={t('workshop.text_14')} allowClear />}</>}
      {draft.kind === 'map' && draft.events.includes('spores') && <WorkPickerField label={t('workshop.text_15')} mode="multi" entries={Object.values(catalog.cards).filter(c => c.cardType === 'trap').map(c => ({ definition: c }))} catalog={catalog} value={draft.sporeCardIds ?? []} onChange={ids => update({ sporeCardIds: ids })} />}<details className="effect-text-preview"><summary>{t('workshop.text_16')}</summary><pre className="generated-effect">{effectText(draft.scripts, draft.kind === 'card' ? draft.cardType : undefined, passiveProgram(draft), draft.effectGraph)}</pre></details><div className="image-control"><label className="button secondary"><ImagePlus size={16} />{t('workshop.jsx.143')}<input hidden type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={e => void imageFile(e.target.files?.[0])} /></label><HelpTip text={t('workshop.jsxp.15', { p0: tp(draft.kind === 'card' || draft.kind === 'character' ? t('workshop.s146') : t('workshop.s147')) })} />{draft.image && <button className="text-button" onClick={() => update({ image: undefined })}>{t('workshop.jsx.144')}</button>}</div>
      {/* FB-120（真人 2026-11-30，DEV-136）：「持有期间的展示」这一节排在「作品图像」之后（作者挑完图就在下面
          决定这颗徽标怎么画，不用翻到别的标签页）。只有储备效果与 GIFT 卡显示，判定与对局读取同一处。
          FB-137（DEV-192）：全局效果那一节换成「场地特效」——它没有真实持有者，棋盘徽标那一族挂不上去。 */}
      {supportsDisplayEffect(draft) && <DisplayEffectEditor display={draft.display} owner={draft.id} readonly={draft.locked} change={next => update({ display: next })} />}{draft.kind === 'global' && <FieldFxEditor fieldFx={draft.fieldFx} owner={draft.id} readonly={draft.locked} change={next => update({ fieldFx: next })} />}{draft.kind === 'card' && draft.cardType === 'field' && <>
        <FieldFxEditor fieldFx={draft.fieldFx} owner={draft.id} readonly={draft.locked} change={next => update({ fieldFx: next })} />
        <FieldBackgroundEditor background={draft.background} readonly={draft.locked} change={next => update({ background: next })} />
      </>}</section>;
  const sandboxView = sandbox && <GameSandbox draft={sandbox.draft} initial={sandbox.scene} close={() => setSandbox(undefined)} onFault={(sourceId, blockId) => {
    // FB-026：沙盒里点「查看出错节点」→ 返回编辑、切到效果页，并把位置交给节点图去选中。
    // 走 saveLocation 而不是定时器：节点图是懒加载的，挂载时机不固定，等 ref 会偶发抓空。
    setSandbox(undefined);
    const inlineOwner = !!draft && inlineReservesOf(draft).some(reserve => reserve.id === sourceId);
    // 出错来自别的作品（内置卡 / 地图事件 / 储备）时顺带切过去；当前有未保存改动则不切，免得吞掉草稿。
    const other = sourceId !== draft?.id && !inlineOwner ? library.definitions.find(item => item.id === sourceId) : undefined;
    const switched = !!other && !dirty;
    if (switched && other) edit(other); else selectPage(inlineOwner ? sourceId : '');
    setTab('effects');
    setSaveLocation({ definitionId: sourceId, blockId });
    setCompileError('');
    if (!blockId) notify(t('workshop.value_35'));
    else if (switched && other) notify(t('workshopx.9286', { p0: other.name, p1: blockId }));
    else if (inlineOwner || sourceId === draft?.id) notify(t('workshopx.9287', { p0: blockId }));
    else notify(t('workshopx.9255', { p0: blockId, p1: other?.name ?? sourceId }));
  }} />;
  // FB-142：模板编辑面——与作品同一套节点图编辑器（不带属性页与 AI 编写）。保存＝同 ID 原地覆盖；
  // 「新建图」只给计算／执行子图、「事件与常驻图模板」那一节收起（subgraphLibrary 档）。
  // 挂载回写（user=false）只把迁移／签名同步后的文档收进来，不标「未保存」；作者真动了才标。
  if (templateEdit) return <>{inspection && <ContentDetails item={inspection} catalog={catalog} close={() => setInspection(undefined)} />}<div className="workshop-editor"><div className="editor-header"><div><button className="icon-button" onClick={() => { if (templateEdit.dirty && !confirm(t('workshop.s133'))) return; setTemplateEdit(undefined); }} aria-label={t('workshop.arialabel')}><ArrowLeft size={20} /></button><div><h1>{templateDisplayName(templateEdit.template)}<span className="editor-state">{templateEdit.dirty ? t('workshop.s135') : t('workshop.s136')}</span></h1>{templateEdit.template.sourceName && <small className="editor-template-source">{t('subgraph.template_source', { source: templateEdit.template.sourceName })}</small>}</div></div><div className="inline-actions"><button className="button primary" disabled={templateSaving} onClick={() => void saveTemplateEdit()}><Save size={16} />{t('subgraph.template_save')}</button></div></div><GraphEditor key={templateEdit.template.id} definition={templateDefinition(templateEdit.template)} catalog={catalog} templates={templates} onSaveTemplates={saveTemplates} templateSourceName={templateEdit.template.sourceName} entryGraphId={templateEdit.template.entryGraphId} subgraphLibrary onChange={(patch, user) => { if (!patch.effectGraph) return; setTemplateEdit(previous => previous ? { template: { ...previous.template, document: patch.effectGraph! }, dirty: previous.dirty || !!user } : previous); }} /></div></>;
  if (sandbox && draft?.kind !== 'map') return sandboxView;
  if (draft) return <>{sandboxView}{inspection && <ContentDetails item={inspection} catalog={catalog} close={() => setInspection(undefined)} />}<div hidden={!!sandbox} className={`workshop-editor ${draft.locked ? 'is-locked' : ''} `}><div className="editor-header"><div><button className="icon-button" onClick={() => { if (dirty && !confirm(t('workshop.s133'))) return; setDraft(undefined); }} aria-label={t('workshop.arialabel')}><ArrowLeft size={20} /></button><div><h1>{draft.name}<span className="editor-state">{draft.locked ? t('workshop.s134') : dirty ? (draftStatus || t('workshop.s135')) : t('workshop.s136')}</span></h1></div></div><div className="inline-actions"><button className="button secondary" disabled={!!draft.locked} title={draft.locked ? t('workshop.s137') : undefined} onClick={() => { edit(copyDefinitions([draft])[0]); setDirty(true); }}><Copy size={16} />{t('workshopx.9298')}</button><button hidden={draft.kind === 'subgraph'} className="button secondary" onClick={() => test()} disabled={!!compileError}><FlaskConical size={16} />{t('workshop.jsx.129')}</button><button hidden={draft.kind === 'subgraph'} className="button secondary" onClick={openSandbox} disabled={!!compileError}>{t('workshop.jsx.130')}</button><button className="button primary" disabled={saving || !!draft.locked} title={draft.locked ? t('workshop.s138') : undefined} onClick={save}><Save size={16} />{saving ? t('workshop.s139') : t('workshop.s140')}</button></div></div>
    {draft.locked && <p className="lock-notice" role="status">{t('workshop.text_0')}<button className="text-button" onClick={() => { setDraft(undefined); }}>{t('workshop.jsx.131')}</button></p>}<div className="editor-tabs"><button className={tab === 'properties' ? 'active' : ''} onClick={() => setTab('properties')}>{draft.kind === 'map' ? t('workshop.s141') : t('workshop.s142')}</button><button className={tab === 'effects' ? 'active' : ''} onClick={() => setTab('effects')}>{t('workshop.jsx.132')}<span>{draft.scripts?.length ?? 0}</span></button><span className="subtle">{draft.id} · r{draft.revision}</span><button type="button" className="block-guide-button" onClick={() => setGuideOpen(true)} aria-label={t('workshop.arialabel.2')} title={helpText(t('workshop.arialabel.2'), t('workshop.jsx.148'))}><CircleHelp size={18} /></button></div>{guideOpen && <GraphGuide definition={activeDefinition ?? draft} context={guideContext} templates={templates} catalog={catalog} close={() => setGuideOpen(false)} />}
    <div className={(draft.kind === 'card' || draft.kind === 'character' || draft.kind === 'active') ? 'card-editor-layout' : undefined}><div className="editor-main">{(tab === 'properties' || draft.kind === 'map') ? <div hidden={tab !== 'properties'} inert={draft.kind === 'map' && saving} className={`editor-properties ${draft.kind === 'map' ? 'map-workspace-properties' : ''}`}>{draft.kind === 'map' ? <MapEditor key={draft.id} map={draft} onChange={patch => update(patch)} profile={mapProfile} onProfile={setMapProfile} settings={propertyForm} /> : propertyForm}
    </div> : null}{(tab === 'effects' || compileError) && <div style={tab === 'effects' ? undefined : { display: 'none' }} className={`effects-layout ${testOpen ? 'with-test' : ''}`}><div className="effects-main">
      {/* FB-054：这块卡内储备编辑器原本只在卡片下渲染，现在角色同样能带——控件一份不改，只放开种类判定。 */}
      {supportsInlineReserves(draft) && <section className="inline-reserve-editor" aria-label={t('workshop.arialabel.3')}>
        <div className="inline-actions">
          <label><HelpLabel label={t('workshop.text_17')} tip={draft.kind === 'character' ? t('workshop.inline_reserve_hint_character') : undefined} /><select value={inline?.id ?? ''} onChange={event => { if (propertyDirty) { confirm(t('workshop.reserve_switch_save_first')); return; } selectPage(event.target.value); }}>
            <option value="">{draft.kind === 'character' ? t('workshop.text_18.2') : t('workshop.text_18')}</option>
            {inlineReserves.map(reserve => <option key={reserve.id} value={reserve.id}>{reserve.name || t('workshop.value_36')}</option>)}
          </select></label>
          <button className="button secondary" disabled={!!compileError || inlineReserves.length >= 16} onClick={addInlineReserve}>{t('workshop.jsx.145')}</button>
        </div>
        {inline && <>
          <div className="form-columns">
            <label>{t('workshop.text_19')}<input value={inline.name} maxLength={80} onChange={event => updateEffectPage({ name: event.target.value })} /></label>
            <label>{t('workshop.name_ruby_short')}<input value={inline.nameRuby ?? ''} maxLength={80} onChange={event => updateEffectPage({ nameRuby: event.target.value || undefined })} /></label>
            <label>{t('workshop.text_2')}<select value={inline.stacking} onChange={event => updateEffectPage({ stacking: event.target.value as ReserveDefinition['stacking'] })}>
              <option value="cross">{t('workshop.text_21')}</option><option value="stack">{t('workshop.text_22')}</option>
            </select></label>
            <label>{t('workshop.text_5')}<select value={inline.unit} onChange={event => updateEffectPage({ unit: event.target.value as DurationUnit })}>
              {Object.entries(DURATION_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select></label>
          </div>
          <label>{t('global.effect_kind')}<select aria-label={t('global.effect_kind')} value={inline.kind} onChange={event => updateEffectPage({ kind: event.target.value as 'reserve' | 'global' })}><option value="reserve">{t('common.content_kind.reserve')}</option><option value="global">{t('global.kind')}</option></select></label><label><HelpLabel label={t('workshop.text_24')} tip={descriptionHint} /><textarea rows={2} maxLength={2000} value={inline.description} onChange={event => updateEffectPage({ description: event.target.value })} /></label>
          <label>{t('workshop.flavor_text')}<textarea rows={2} maxLength={2000} value={inline.flavorText ?? ''} onChange={event => updateEffectPage({ flavorText: event.target.value || undefined })} /></label>
          <MusicEditor key={inline.id} music={inline.music} readonly={draft.locked} change={music => updateEffectPage({ music } as Partial<Definition>)} />
          {/* FB-120（DEV-136）：卡内储备这一页也带一节「持有期间的展示」——与主属性页那份是同一个组件，
              控件一字不差（真人 2026-11-30 要求两类储备都能配）。
              第三轮（真人 16:2x）：卡内储备那一层没有「导入图片」的入口，所以这里把**主作品**的名字与有没有图
              递给控件，让它把「作品图像」那一档写清楚是套主作品那张图（对局里也是这么现算的，两边同源）。
              FB-137（DEV-192）：这一页按内层效果的种类分流——储备效果照旧是展示节，
              **全局效果**换成场地特效节（同一份控件、同样把主作品递给它的 imageOwner）。 */}
          {inline.kind === 'reserve'
            ? <DisplayEffectEditor display={inline.display} owner={inline.id} imageOwner={{ name: draft.name, hasImage: !!draft.image }} readonly={draft.locked} change={next => updateEffectPage({ display: next })} />
            : <FieldFxEditor fieldFx={inline.fieldFx} owner={inline.id} imageOwner={{ name: draft.name, hasImage: !!draft.image }} readonly={draft.locked} change={next => updateEffectPage({ fieldFx: next })} />}
          <div className="inline-actions"><code>{inline.id}</code><button className="button secondary" onClick={() => void copyReserveLink(inline)}>{t('workshop.jsx.111')}</button><button className="text-button danger" onClick={removeInlineReserve}>{t('workshop.jsx.146')}</button></div>
        </>}
      </section>}
      <div className="inline-actions"><button type="button" className="button secondary" onClick={() => setReferenceOpen(true)}>{t('workshop.jsx.108')}</button><HelpTip text={t('workshop.jsx.113')} /></div>{referenceOpen && <WorkPicker mode="copy" title={t('workshop.jsx.108')} entries={referenceEntries} onClose={() => setReferenceOpen(false)} notify={notify} />}<EffectEditor key={aiEpoch} onGuideContext={setGuideContext} catalog={catalog} ref={editor} definition={activeDefinition!} readOnly={!!draft.locked} templates={templates} onSaveTemplates={saveTemplates} templateSourceName={draft.name} ownInlineReserves={inlineReserves} costGraphId={draft.kind === 'card' ? draft.costGraphId : undefined} onValidateSnapshot={validateSnapshot} snapshotSharesLibrary={!!inlineReserves.length} onReference={(kind, id) => {
      const work = kind === 'subgraph' ? catalog.subgraphs?.[id] : undefined;
      if (work) setInspection(inspectDefinition(work));
    }} onChange={updateEffectPage} saveLocation={saveLocation} errorMessage={compileError} onError={(message, blockId) => { setCompileError(message); setCompileBlockId(blockId); }} /><div className="effects-footer"><span>{t('workshop.jsxp.16', { p0: tp(activeDefinition!.scripts?.length ?? 0), p1: tp(JSON.stringify(activeDefinition!.scripts ?? []).length) })}</span><span>{t('workshop.jsx.149')}</span></div>{/* FB-105（真人 2026-11-25 01:11：「目前AI编写部分非常占地方且预览和上下折叠会反复改变界面布局。将其放到制作界面最底下（节点图的更下方）」）：
       这颗按钮与它点开的那一块原本夹在卡内储备编辑器与节点图中间：一展开就把整张节点图往下顶，面板里那份预览加两处折叠
       （引用清单、编译问题）再变一次高度，作者每开一次都要重新找回节点图。现在按钮和面板一起挪到节点图下面，展开只往下长，
       节点图那块的位置与高度不再跟着变。 */}{/* FB-105 返工（真人 2026-11-25 10:47）：这里不再另放一颗「AI 编写」按钮——那块自己就是一行可折叠标题，
                          点同一行展开与收起；「撤销 AI 应用」交出去放进那一行的右端（有得撤才出现）。 */}<AiComposer key={draft.id} definition={draft} catalog={catalog} open={aiOpen} close={() => setAiOpen(false)} openPanel={() => setAiOpen(true)} apply={applyAi} extra={aiUndo && aiUndo.before.id === draft.id ? <button className="button secondary" onClick={undoAi}>{t('workshop.jsx.147')}</button> : null} /></div>{testOpen && <aside className="test-panel"><div className="section-heading"><h3><FlaskConical size={17} />{t('workshop.jsx.150')}</h3><button className="icon-button" onClick={() => setTestOpen(false)} aria-label={t('workshop.arialabel.4')}><X size={16} /></button></div><NumberField label={t('workshop.label.4')} value={seed} min={0} max={4294967295} onChange={setSeed} /><label>{t('workshop.text_10.2')}<select value={selectedTestHook && testHooks.includes(selectedTestHook) ? selectedTestHook : testHooks[0] ?? ''} onChange={e => test(e.target.value as Hook)}>{testHooks.map(id => <option value={id} key={id}>{id === 'onPlay' ? cardActivationLabel(activeDefinition!.kind === 'card' ? activeDefinition!.cardType : undefined) : HOOK_LABELS[id]}</option>)}</select></label><button className="button secondary wide" disabled={!testHooks.length} onClick={() => test(testSession?.activation.hook)}><Play size={15} />{t('workshop.jsx.151')}</button>{trace && <><div className={`test-result ${trace.error ? 'error' : ''}`}><strong>{trace.error ? t('workshop.s148') : trace.waiting ? t('workshop.s149') : trace.steps.length ? t('workshop.s150') : t('workshop.s151')}</strong><span>{t('workshop.jsxp.17', { p0: tp(trace.operations) })}</span>{trace.error && <p>{trace.error}<br />{t('workshop.jsxp.18', { p0: tp(trace.blockId ?? t('workshop.s152')) })}</p>}</div>{testState?.pending?.kind === 'effect' && <div className="test-choices"><p>{testState.pending.label}</p>{testState.pending.options.map(o => <button className="button secondary" key={o.value} onClick={() => testAnswer(o.value)}>{o.label}</button>)}</div>}<div className="trace-controls"><button className="button secondary" disabled={cursor <= 0} onClick={() => step(cursor-1)}>{t('workshop.jsx.152')}</button><span>{trace.steps.length ? cursor+1 : 0} / {trace.steps.length}</span><button className="button secondary" disabled={cursor >= trace.steps.length-1} onClick={() => step(cursor+1)}><SkipForward size={14} />{t('workshop.jsx.153')}</button></div><div className="trace-controls"><button className="button secondary" onClick={() => step(cursor + 1)}>{t('workshop.jsx.154')}</button><button className="button secondary" onClick={stepOver}>{t('workshop.jsx.155')}</button></div><label>{t('workshop.jsx.156')}<select value={watchedVariable} onChange={e => setWatchedVariable(e.target.value)}><option value="">{t('workshop.jsx.157')}</option>{activeDefinition?.effectGraph?.variables.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}</select></label>{watchedVariable && <pre>{JSON.stringify(trace.steps[cursor]?.variables[watchedVariable] ?? null, null, 2)}</pre>}<h4>{t('workshop.jsx.158')}</h4><code>{trace.steps[cursor]?.op ?? '—'}<br />{trace.steps[cursor]?.blockId ?? ''}</code><h4>{t('workshop.jsx.159')}</h4>{traceWork && <button className="button secondary" onClick={() => setInspection({ ...inspectDefinition(traceWork), blockId: traceSite?.nodeId })}>{t('subgraph.trace_open', { name: traceWork.name })}</button>}<pre>{JSON.stringify(trace.steps[cursor]?.graph ?? {}, null, 2)}</pre><h4>{t('workshop.jsx.160')}</h4><pre>{JSON.stringify(trace.steps[cursor]?.variables ?? {}, (key, value) => key && isInfinite(value) ? displayValue(value) : value, 2)}</pre><h4>{t('workshop.jsx.161')}</h4>{testState?.players.map(p => <div className="test-player" key={p.id}><strong>{p.name}</strong><span>{t('workshop.jsxp.19', { p0: tp(displayValue(p.hp)), p1: tp(displayValue(p.stars)), p2: tp(p.hand.length) })}</span></div>)}</>}</aside>}</div>}</div>{tab === 'properties' && draft.kind === 'card' && <aside className="panel live-card-preview" aria-label={t('workshop.arialabel.5')}><h2>{t('workshop.jsx.162')}</h2><HandCard card={draft} showFlavor showRuby showTags actives={activeDefsFor(catalog, draft)} aria-disabled="true" tabIndex={-1} /></aside>}{tab === 'properties' && draft.kind === 'character' && <aside className="panel live-card-preview" aria-label={t('workshop.arialabel.6')}><h2>{t('workshop.jsx.163')}</h2><CharacterCard character={draft} showFlavor showRuby showTags actives={activeDefsFor(catalog, draft)} /></aside>}{/* DEV-247（真人 2026-12-25）：主动效果的作品编辑页也加一份卡面预览——复用对局那颗 ActiveCard，实例照 grantActive 的口径合成（满次数、起始冷却、可用，见 shared/active.ts 的 previewActiveInstance），预览与局内刚发出的那颗同一副面孔；样式在 minimal.css／theme-dark.css 给 `.live-card-preview .active-card` 一档。 */}{tab === 'properties' && draft.kind === 'active' && <aside className="panel live-card-preview" aria-label={t('workshop.arialabel.28')}><h2>{t('workshop.jsx.190')}</h2><ActiveCard def={draft} inst={previewActiveInstance(draft)} aria-disabled="true" tabIndex={-1} /></aside>}</div>
  </div></>;
  return <div className="page-inner workshop-page"><div className="page-heading"><div><h1>{t('workshop.text_25')}</h1></div><div className="inline-actions">{/* FB-117 追加修正（真人 2026-11-28 03:31：「需要将工坊中“管理作品”按钮放到“排序/筛选”旁边」）：
      那颗开关从页头这一排（随页面滚走）搬到下面筛选行里、紧挨着「排序 · 筛选」——它和标签／搜索／排序·筛选一样，是翻列表时
      反复要用的，搬过来之后正好落在吸顶那一整块里，滚到列表底下也能就地开与关（见同一屏的 `.workshop-filter`）。
      页头这一排剩下导入内容包／导出工坊／卡组预设那三颗低频动作。 */}
    <button className="button secondary" onClick={() => importRef.current?.click()}><Upload size={16} />{t('workshop.jsx.164')}</button><button className="button secondary" onClick={() => offerExport(library, t('workshop.s153'), 0)}><Download size={16} />{t('workshop.jsx.165')}</button><button className="button secondary" type="button" aria-pressed={deckPresetsOpen} title={t('workshop.deck_presets_hint')} onClick={() => setDeckPresetsOpen(value => !value)}><Wand2 size={16} />{t('workshop.deck_presets')}</button><button className="button secondary" type="button" aria-pressed={batchAiOpen} onClick={() => setBatchAiOpen(value => !value)}><Wand2 size={16} />{t('workshop.batch_ai.title')}</button></div></div><input ref={importRef} type="file" accept=".ojpack,.zip,.json" multiple hidden onChange={e => void importFiles(e.target.files ?? undefined)} />{library.migrationIssues?.map(issue => <p role="alert" key={issue.id}>{t('workshop.jsxp.20', { p0: tp(issue.id), p1: tp(issue.message) })}</p>)}{deckPresetsOpen && <DeckPresetManager catalog={catalog} notify={notify} close={() => setDeckPresetsOpen(false)} />}{batchAiOpen && <BatchAiComposer catalog={catalog} savePack={savePack} notify={notify} close={() => setBatchAiOpen(false)} />}<div className="workshop-library-layout"><div className="workshop-works"><div className="workshop-library-bar"><div className="workshop-create-strip"><button className="button secondary" onClick={() => create('card')}><Plus size={16} />{t('workshop.jsx.166')}</button><button className="button secondary" onClick={() => create('character')}><Plus size={16} />{t('workshop.jsx.167')}</button><button className="button secondary" onClick={() => create('map')}><Plus size={16} />{t('workshop.jsx.168')}</button><button className="button secondary" onClick={() => create('reserve')}><Plus size={16} />{t('workshop.jsx.169')}</button><button className="button secondary" onClick={() => create('global')}><Plus size={16} />{t('global.new')}</button><button className="button secondary" onClick={() => create('active')}><Plus size={16} />{t('active.new')}</button></div><div className="workshop-filter"><div className="tabs">{(['all','card','character','map','reserve','global','active'] as const).map(k => <button key={k} className={filter === k ? 'active' : ''} onClick={() => setFilter(k)}>{({ all: t('workshop.value_0'), ...kindLabels })[k]} <span>{library.definitions.filter(d => k === 'all' || d.kind === k).length}</span></button>)}</div><label className="search-box"><Search size={16} /><input placeholder={t('workshop.placeholder')} value={query} onChange={e => setQuery(e.target.value)} /></label><div className="inline-actions work-filter-actions">{/* 真人 2026-11-28 03:31 追加修正（FB-117）：「管理作品」搬到这里，紧挨「排序 · 筛选」 */}<button className="button secondary" type="button" disabled={managingBusy} aria-pressed={managing} onClick={() => {
      setManaging(!managing);
      setSelection(new Set());
    }}>{managing ? t('workshop.value_37') : t('workshop.value_38')}</button><button type="button" className={`button secondary work-filter-open ${filterConditionCount ? 'is-active' : ''}`} aria-haspopup="dialog" aria-expanded={filterOpen} title={t('workshop.title')} onClick={() => setFilterOpen(open => !open)}>{t('workshop.jsx.195')}{filterConditionCount ? <span>{filterConditionCount}</span> : ''}</button></div></div>
    {managing && <section className="inline-actions work-management" aria-label={t('workshop.arialabel.7')}>
      <button className="button secondary" disabled={managingBusy || !filtered.length} onClick={() => toggleSelection(filtered.map(item => item.id), !allVisibleSelected)}>{allVisibleSelected ? t('workshop.value_39') : t('workshop.value_40')}</button>
      <span aria-live="polite">{t('room.ui.body1', { p0: selectedWorks.length })}</span>
      <button className="button secondary" disabled={managingBusy || !selectedWorks.length} onClick={() => setSelection(new Set())}>{t('workshop.jsx.172')}</button>
      <button className="button secondary" disabled={managingBusy || !selectedWorks.length} onClick={() => {
        // FB-011：把选中的作品打包成单个 .ojpack 文件，导入端可直接读取（按编号合并进内容库）。
        // FB-040：只读作品不能被单独导出，先排除掉再打包。
        const { kept, skipped } = withoutReadOnly(selectedWorks);
        if (!kept.length) { notify(skipped ? t('workshopx.9256', { p0: skipped }) : t('workshop.s154')); return; }
        offerExport({ format: 'orange-forge', version: CONTENT_VERSION, name: t('workshopx.9257', { p0: kept.length }), definitions: kept }, t('workshopx.9258', { p0: kept.length }), skipped, t('workshopx.9311', { p0: kept.length, p1: skipped ? t('workshopx.9312', { p0: skipped }) : '' }));
      }}><Download size={16} />{t('workshopm.9310')}</button>
      <button className="button secondary" disabled={managingBusy || !selectedWorks.length} onClick={() => void manageWorks('copy')}><Copy size={16} />{t('workshop.jsx.173')}</button>
      <button className="button secondary danger" disabled={managingBusy || !selectedWorks.length} onClick={() => void manageWorks('delete')}><Trash2 size={16} />{t('workshop.jsx.174')}</button>
    </section>}</div>{/* FB-117（真人 2026-11-28 02:49：「目前有些地方的按键或其它元素等会随着整个页面移动而滚动，保留固定在页面上/下方可能会更易于使用。例如说，工坊界面里上面的新建、管理、搜索筛选排序等等」）：
        上面这一整块——新建那四颗、类型标签／搜索／排序·筛选、打开「管理作品」之后那一排批量操作——由
        `.workshop-library-bar` 吸在页面顶上，往下翻作品列表时一直够得着（见 minimal.css）。
        这份「继续草稿」面板与导入子图模板的弹窗不是常驻控件，从「新建与筛选之间」挪到这一整块之后，
        免得它们把顶上那一条越顶越高（草稿行本身一条没变，走查仍按名字点「继续草稿 · …」）。 */}
    {templateFile && <GraphSnapshotDialog title={t('subgraph.import_title')} items={fileGraphChoices(templateFile)} actions={[{ label: t('subgraph.import_picked'), run: ids => saveTemplates(chooseFileTemplates(templateFile, ids)) }]} close={() => setTemplateFile(undefined)} />}{savedDrafts.length > 0 && <section className="panel draft-list"><h2>{t('workshop.jsx.170')}</h2>{savedDrafts.map(saved => <div key={saved.id}><button className="button secondary" onClick={() => saved.kind === 'subgraph' ? void recoverTemplateDraft(saved) : edit(saved)}>{saved.kind === 'subgraph' ? t('subgraph.template_recover', { name: saved.name }) : t('workshop.jsxp.21', { p0: tp(saved.name) })}</button><button className="text-button" onClick={() => { void writeGraphDraft(undefined, saved.id).then(() => setSavedDrafts(previous => previous.filter(d => d.id !== saved.id))); }}>{t('workshop.jsx.171')}</button></div>)}</section>}
    {/* FB-060（真人 11-12 18:29）：一行一件作品，把要显示的内容与主页「随机作品」（HomeShowcase / FB-037）对齐——
        小图（卡片 / 角色 / 储备走 CardArt，地图走 Board 的棋盘整体外观，FB-010 口径：棋盘配色不随主题变色）、
        类型与修订号（与主页同一条词条 room.ui.jsxp.8）、名称（只读徽标照常）、说明（没有说明时那句「暂无说明」）、
        标签胶囊、行尾作者与「编辑」提示。作品 ID 不进正文、只留在悬停提示里：
        e2e 大量按 .work-card 的可见文本 filter({hasText}) 定位，正文塞 ID 会把搜索与标签筛选那一类用例带歪。
        排版仍是一行行：样式只加在 minimal.css 的 .workshop-page .work-card 那一层，styles.css 里的四列大卡不动。 */}
    <div className="workshop-grid">{filtered.map(item => {
      const workId = t('workshop.jsx.work_id', { p0: item.id });
      return <button className="work-card" key={item.id} style={cardHueStyle(item)} title={managing ? undefined : `${t('workshop.value_41')}\n${workId}`} disabled={managingBusy}
        aria-pressed={managing ? selection.has(item.id) : undefined}
        {...(managing ? {} : pressWork(() => setInspection(inspectDefinition(item))))}
        onClick={() => managing ? toggleSelection([item.id], !selection.has(item.id)) : edit(item)}>
        <span className="work-card-art" aria-hidden="true">{item.kind === 'map'
          ? <Board map={item as MapDefinition} small />
          : <CardArt item={item} />}</span>
        <span className="work-card-info">
          <span className="small-label">{t('room.ui.jsxp.8', { p0: tp(contentWorkLabel(item)), p1: tp(item.revision) })}</span>
          <h3>{item.name}{item.locked && <span className="work-lock-badge" title={t('workshop.title.2')}>{t('workshop.s134')}</span>}</h3>
          <p className="work-card-desc"><CardText text={item.description || t('room.ui.s228')} /></p>
          {item.kind !== 'map' && !!item.tags?.length && <span className="tag-chips">{item.tags.map(tag => <em key={tag} style={tagChipStyle(tag)}>#{tag}</em>)}</span>}
          <span className="work-card-footer"><span>{item.author}</span><span>{managing ? (selection.has(item.id) ? <><CheckSquare size={16} />{t('workshop.jsx.175')}</> : <><Square size={16} />{t('workshop.jsx.176')}</>) : <>{t('workshop.jsx.194')}<ArrowRight size={14} /></>}</span></span>
        </span>
      </button>;
    })}{!filtered.length && <div className="empty-state"><p>{t('room.ui.text_1.4')}</p></div>}</div></div>
    <aside className="panel workshop-templates" aria-label={t('subgraph.template_library')}>
      <h2>{t('subgraph.template_library')} ({templates.length})</h2>
      {/* FB-142：直接新建一颗模板（不再只能从实际作品导出）——先选种类（事件根再选触发时机），
          创建即落库并打开编辑面。导入文件那颗原位不动。 */}
      <div className="inline-actions"><button className="button secondary" onClick={() => setTemplateNew(previous => previous ? undefined : { kind: 'function', hook: 'onPlay' })}>{t('subgraph.template_new')}</button><label className="button secondary">{t('subgraph.template_file_import')}<input type="file" accept=".ojgraph,application/json" hidden onChange={event => {
        const file = event.target.files?.[0]; event.target.value = ''; if (file) void importTemplateFile(file);
      }} /></label></div>
      {templateNew && <form className="template-rename" onSubmit={event => { event.preventDefault(); void createTemplate(); }}>
        <label>{t('subgraph.template_new_kind')}<select value={templateNew.kind} onChange={event => setTemplateNew({ kind: event.target.value as SubgraphTemplateKind, hook: 'onPlay' })}>
          <option value="function">{t('subgraph.function')}</option>
          <option value="procedure">{t('subgraph.procedure')}</option>
          <option value="event">{t('subgraph.event_kind')}</option>
          <option value="passive">{t('subgraph.passive_kind')}</option>
        </select></label>
        {templateNew.kind === 'event' && <label>{t('subgraph.template_new_hook')}<select value={templateNew.hook} onChange={event => setTemplateNew(previous => previous ? { ...previous, hook: event.target.value as Hook } : previous)}>{Object.entries(HOOK_LABELS).map(([hook, label]) => <option key={hook} value={hook}>{label}</option>)}</select></label>}
        <div className="inline-actions">
          <button type="submit" className="button primary">{t('subgraph.template_new_create')}</button>
          <button type="button" className="text-button" onClick={() => setTemplateNew(undefined)}>{t('workshop.jsx.103')}</button>
        </div>
      </form>}
      {!!templates.length && <ul>{templates.map(template => <li key={template.id}>
        <strong>{templateDisplayName(template)}</strong>
        {template.sourceName && <small className="template-source">{t('subgraph.template_source', { source: template.sourceName })}</small>}
        {templateRename?.id === template.id ? <form className="template-rename" onSubmit={event => {
          event.preventDefault(); void renameTemplate();
        }} onKeyDown={event => {
          if (event.key === 'Escape' && !event.nativeEvent.isComposing && !renamingTemplate) setTemplateRename(undefined);
        }}>
          <label>{t('subgraph.template_display_name')}
            <input autoFocus maxLength={subgraphTemplateNameLimit} placeholder={template.name}
              value={templateRename.displayName} disabled={renamingTemplate}
              onChange={event => setTemplateRename({ id: template.id, displayName: event.target.value })} />
          </label>
          <small>{t('subgraph.template_restore_hint')}</small>
          <div className="inline-actions">
            <button type="submit" className="button primary" disabled={renamingTemplate}>{t('subgraph.template_save_name')}</button>
            <button type="button" className="text-button" disabled={renamingTemplate} onClick={() => setTemplateRename(undefined)}>{t('workshop.jsx.103')}</button>
          </div>
        </form> : <div className="inline-actions">
          {/* FB-142：编辑已有模板——打开与作品同一套节点图编辑面，保存同 ID 原地覆盖。 */}
          <button className="text-button" onClick={() => { setTemplateNew(undefined); setTemplateEdit({ template, dirty: false }); }}>{t('subgraph.template_edit')}</button>
          <button className="text-button" disabled={renamingTemplate} onClick={() => setTemplateRename({ id: template.id, displayName: template.displayName ?? template.name })}>{t('subgraph.template_rename')}</button>
          <button className="text-button" onClick={() => downloadGraphFile({ kind: 'subgraph', template })}>{t('subgraph.template_export')}</button>
          <button className="text-button" disabled={renamingTemplate} onClick={() => void deleteTemplate(template)}>{t('subgraph.template_delete')}</button>
        </div>}
      </li>)}</ul>}
    </aside></div>{pendingImport && <div className="import-lock-scrim"><div className="import-lock-panel" role="dialog" aria-modal="true" aria-label={t('workshop.arialabel.8')}>
    <h2>{t('workshop.text_26')}</h2>
    <p>{t('workshop.jsxp.22', { p0: tp(pendingImport.file), p1: tp(pendingImport.pack.name), p2: tp(pendingImport.pack.definitions.length) })}</p>
    <label>{t('workshop.text_27')}<input type="password" aria-label={t('workshop.arialabel.8')} value={lockPassword} placeholder={t('workshop.placeholder.2')} onChange={event => { setLockPassword(event.target.value); setLockError(''); }} onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) void confirmImportLock(false); }} /></label>
    {!!lockError && <p role="alert">{lockError}</p>}
    <div className="inline-actions"><button className="button primary" onClick={() => void confirmImportLock(false)}>{t('workshop.jsx.177')}</button><button className="button secondary" onClick={() => void confirmImportLock(true)}>{t('workshop.jsx.178')}</button><button className="button secondary" onClick={() => { setPendingImport(undefined); setLockPassword(''); setLockError(''); }}>{t('workshop.jsx.103')}</button></div>
  </div></div>}{pendingExport && <div className="import-lock-scrim"><div className="import-lock-panel export-choice-panel" role="dialog" aria-modal="true" aria-label={t('workshop.arialabel.9')}>
    <h2>{t('workshop.jsxp.23', { p0: tp(pendingExport.pack.name) })}<HelpTip text={t('workshop.text_28')} /></h2>
    <p>{t('workshop.jsxp.24', { p0: tp(pendingExport.pack.definitions.length), p1: tp(pendingExport.skipped > 0 && t('workshopx.9260', { p0: pendingExport.skipped })) })}</p>
    <div className="inline-actions">
      <button className="button primary" onClick={() => void finishExport(false)}>{t('workshop.jsx.179')}</button>
      <button className="button secondary" disabled={!pendingExport.hasPassphrase} title={pendingExport.hasPassphrase ? undefined : t('workshop.s156')} onClick={() => void finishExport(true)}>{t('workshop.jsx.180')}</button>
    </div>
    {!pendingExport.hasPassphrase && <p role="status" className="export-choice-need">{t('workshop.text_29')}<button className="text-button" onClick={() => { setPendingExport(undefined); openSettings(); }}>{t('workshop.jsx.181')}</button></p>}
    <div className="inline-actions"><button className="button secondary" onClick={() => setPendingExport(undefined)}>{t('workshop.jsx.103')}</button></div>
  </div></div>}{filterOpen && <WorkshopFilters kind={filter} options={filterOptions} sort={sort} filter={workFilter}
    onSort={setSort} onFilter={setWorkFilter} close={() => setFilterOpen(false)}
    clear={() => { setSort(null); setWorkFilter(EMPTY_WORK_FILTER); }} />}{importCandidates && <WorkPicker mode="multi" title={t('workshop.value_0.5')} entries={importCandidates} catalog={catalog} closeLabel={t('workshop.value_1.4')} confirmLabel={t('workshop.value_2.3')} intro={helpText(t('workshopx.9313', { p0: tp(importCandidates.length), p1: tp(importPacks.length), p2: tp(importPacks.length === 1 ? t('workshopx.9314', { p0: importPacks[0] }) : importPacks.length > 4 ? t('workshopx.9315', { p0: importPacks.slice(0, 4).join('、') }) : t('workshopx.9314', { p0: importPacks.slice(0, 4).join('、') })) }), t('room.ui.text_1.5'))} closure badgeTarget="workshop" onConfirm={(definitions, summary) => void confirmImportSelection(definitions, summary ?? { total: definitions.length, overwritten: 0, readonly: 0 })} onClose={() => setImportCandidates(undefined)} notify={notify} />}{inspection && <ContentDetails item={inspection} catalog={catalog} close={() => setInspection(undefined)} />}</div>;
}
function NumberField({ label, hint, value, min, max, onChange }: { label: string; hint?: string; value: number | null; min: number; max: number; onChange: (n: number) => void }) { return <label><HelpLabel label={label} tip={hint} /><input type="number" min={min} max={max} step={1} value={value ?? ''} disabled={value === null} onChange={e => { const n = Number(e.target.value); if (Number.isFinite(n)) onChange(Math.min(max, Math.max(min, Math.trunc(n)))); }} /></label>; }
function ActiveAmountField({ label, value, onChange }: { label: string; value: number | 'infinite'; onChange: (v: number | 'infinite') => void }) {
  return <div className="character-attribute">
    <NumberField label={label} value={value === 'infinite' ? null : value} min={1} max={1000000} onChange={onChange} />
    <label className="checkbox-label" title="∞"><input type="checkbox" aria-label={`${label}∞`} checked={value === 'infinite'} onChange={event => onChange(event.target.checked ? 'infinite' : 1)} />∞</label>
  </div>;
}
function CharacterAttributeField({ label, value, min, onChange }: {
  label: string; value: import('../shared/types').EffectNumber; min: number; onChange: (value: import('../shared/types').EffectNumber) => void;
}) {
  const infinity = isInfinite(value) ? value.infinity : undefined;
  return <div className="character-attribute">
    <NumberField label={label} value={typeof value === 'number' ? value : null} min={min} max={1000000} onChange={onChange} />
    {([1, -1] as const).map(sign => {
      const name = displayValue({ infinity: sign });
      return <label className="checkbox-label" key={sign} title={name}>
        <input type="checkbox" aria-label={`${label}${name}`} checked={infinity === sign}
          onChange={event => onChange(event.target.checked ? { infinity: sign } : Math.max(0, min))} />
        {name}
      </label>;
    })}
  </div>;
}

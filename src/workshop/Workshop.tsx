import { AiComposer, aiFingerprint } from './AiComposer';
import { TagEditor } from './TagEditor';
import { ImportPicker, type ImportCandidate, type ImportSummary } from './ImportPicker';
import { WorkshopFilters } from './WorkshopFilters';
import { collectWorkFilterOptions, EMPTY_WORK_FILTER, matchesWorkFilter, sortWorks, workFilterConditionCount, type WorkFilter, type WorkSort } from '../shared/workshopQuery';
import { asNumber, displayValue, isInfinite } from '../shared/effectValues';
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, CheckSquare, Copy, Download, FlaskConical, CircleHelp, ImagePlus, Link2, MousePointer2, Play, Plus, Save, Search, SkipForward, Square, Trash2, Upload, X } from 'lucide-react';
import { CONTENT_VERSION, type Activation, type ContentKind, type ContentPack, type Definition, type DurationUnit, type FieldEvent, type GameState, type Hook, type MapDefinition, type PanelType, type ReserveDefinition } from '../shared/types';
import { decodePack, encodePack, mergePack, panelTypes, validatePack } from '../shared/content';
import { createPackLock, readOnlyImport, unlockedImport, verifyPackLock, withoutReadOnly } from '../shared/packLock';
import { storedPassphrase } from '../client/passphrase';
import { defaultDeck, definitions, samplePack, toCatalog } from '../shared/sample';
import { CARD_LABELS, cardTypeLabel, DURATION_LABELS, FIELD_LABELS, HOOK_LABELS, PANEL_LABELS, STAT_LABELS } from '../shared/labels';
import { createGame } from '../engine/game';
import { executeEffect, type EffectTrace } from '../engine/effects';
import { context, uid } from '../engine/helpers';
import { grantReserve } from '../engine/reserves';
import { Board } from '../components/Board';
import { ContentDetails, inspectDefinition, inspectPanel, type Inspection } from '../components/ContentDetails';
import { useInspectPress } from '../components/useInspectPress';
import { GameSandbox, initialScene } from './GameSandbox';
import { HandCard } from '../components/HandCard';
import { CharacterCard } from '../components/CharacterCard';
import { effectText } from '../shared/effectText';
import { EffectEditor, type EditorHandle } from './EffectEditor';
import { GraphGuide } from './GraphGuide';
import { reserveLinkMarkup } from '../shared/reserveLinks';
import { authoredContentLinks, contentLinkMarkup } from '../shared/contentLinks';
import { cardActivationLabel, passiveProgram } from '../shared/effectRoots';
import { walkEffectNodes } from '../shared/effectNodes';
import { ReferenceBrowser } from './ReferenceBrowser';
import { EffectLocationError, type EffectLocation } from '../shared/effectErrors';
import { readGraphDraft, writeGraphDraft, listGraphDrafts } from '../client/graphDrafts';
import { synchronizeCardLibrary } from '../shared/graph/library';
import { cloneGraphDocument } from '../shared/graph/editing';
import { remapGraphReferences } from '../shared/graph/migration';

interface Props { library: ContentPack; initial?: Definition; faultBlockId?: string; savePack: (pack: ContentPack) => Promise<void>; deleteWorks: (ids: string[]) => Promise<void>; notify: (message: string) => void; openSettings: () => void }
const newId = (kind: string) => `${kind}-${crypto.randomUUID().slice(0, 12)}`;
const kindLabels = { card: '卡片', character: '角色', map: '地图', reserve: '储备效果' };
function newReserve(): ReserveDefinition {
  return { id: newId('reserve'), kind: 'reserve', name: '我的新储备效果', description: '', author: '本地创作者', revision: 1, scripts: [], effectGraph: {version:2,graphs:[],variables:[],records:[]}, stacking: 'cross', unit: 'turn' };
}
function copyDefinitions(items: Definition[]): Definition[] {
  const ids = new Map<string, string>();
  for (const item of items) {
    ids.set(item.id, newId(item.kind));
    if (item.kind === 'card') for (const reserve of item.inlineReserves ?? []) ids.set(reserve.id, newId('reserve'));
  }
  const remap = (id: string) => ids.get(id) ?? id;
  function rewrite(definition: Definition) {
    definition.id = remap(definition.id);
    delete definition.workspace;
    if (definition.effectGraph) { definition.effectGraph = cloneGraphDocument(definition.effectGraph); remapGraphReferences(definition.effectGraph, ids); }
    definition.description = authoredContentLinks(definition.description).map(part => typeof part === 'string'
      ? part : contentLinkMarkup(part.kind, part.label, remap(part.id))).join('');
    for (const body of [...definition.scripts.map(script => script.body), definition.passiveEffect?.body ?? []]) walkEffectNodes(body, node => {
      if (node.op === 'grantReserve' || node.op === 'endReserve' || node.op === 'reserveLayers' || node.op === 'consumeReserve') node.reserveId = remap(node.reserveId);
      if (node.op === 'giveCard') node.cardId = remap(node.cardId);
    });
  }
  return items.map(item => {
    const copy = structuredClone(item);
    copy.name = `${item.name.slice(0, 75)} · 副本`;
    copy.revision = 1;
    rewrite(copy);
    if (copy.kind === 'card') for (const reserve of copy.inlineReserves ?? []) rewrite(reserve);
    if (copy.kind === 'character' && copy.hyperId) copy.hyperId = remap(copy.hyperId);
    if (copy.kind === 'map') {
      copy.bossId = remap(copy.bossId);
      copy.wildIds = copy.wildIds.map(remap);
      if (copy.mineCardId) copy.mineCardId = remap(copy.mineCardId);
      if (copy.sporeCardIds) copy.sporeCardIds = copy.sporeCardIds.map(remap);
    }
    return copy;
  });
}
function download(bytes: Uint8Array, name: string) {
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'application/zip' })); const a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
// FB-042：一次选多份文件时，同 ID 的作品只留后读到的那一份（服务端 mergePack 也是按 id 覆盖），
// 免得面板里出现两行同名同 ID、勾了也不知道进哪份。
function mergeImportCandidates(items: ImportCandidate[]) {
  const byId = new Map<string, ImportCandidate>();
  for (const item of items) byId.set(item.definition.id, item);
  return [...byId.values()];
}
export function Workshop({ library, initial, faultBlockId, savePack, deleteWorks, notify, openSettings }: Props) {
  // FB-040 原作者保护（返工）：真人反馈「加密导出」这个勾选离批量导出太远、本身位置也突兀，
  // 改成点下「导出工坊 / 导出所选」之后，在弹窗里当场决定要不要加密。pendingExport 就是这一份
  // 待导出的包、文件名、被跳过的只读作品数、导出后要不要提示，以及这台浏览器有没有作品密码。
  // pendingImport / lockPassword / lockError 仍是导入带锁内容包时的解锁面板状态（FB-042 之后，
  // 解锁或只读导入不再直接落库，而是把这份包的作品送进「选择要导入的作品」候选清单）。
  const [pendingExport, setPendingExport] = useState<{ pack: ContentPack; name: string; skipped: number; done: string; hasPassphrase: boolean }>();
  const [pendingImport, setPendingImport] = useState<{ pack: ContentPack; file: string }>();
  // FB-042：多份内容包 / 多件作品的导入先攒进这份候选，再交给「选择要导入的作品」面板挑。
  const [importCandidates, setImportCandidates] = useState<ImportCandidate[]>();
  const [lockPassword, setLockPassword] = useState('');
  const [lockError, setLockError] = useState('');
  const [filter, setFilter] = useState<ContentKind | 'all'>('all'); const [query, setQuery] = useState(''); const [draft, setDraft] = useState<Definition>();
  // FB-044：排序与筛选（作品库那一行搜索框旁边的面板）。只影响显示，刷新回默认，不写站点数据。
  const [sort, setSort] = useState<WorkSort | null>(null);
  const [workFilter, setWorkFilter] = useState<WorkFilter>(EMPTY_WORK_FILTER);
  const [filterOpen, setFilterOpen] = useState(false);
  const [tab, setTab] = useState<'properties' | 'effects'>('properties'); const [dirty, setDirty] = useState(false); const [saving, setSaving] = useState(false);
  const [compileError, setCompileError] = useState(''); const [testOpen, setTestOpen] = useState(false); const [seed, setSeed] = useState(42); const [trace, setTrace] = useState<EffectTrace>();
  const [compileBlockId, setCompileBlockId] = useState<string>();
  const [saveLocation, setSaveLocation] = useState<EffectLocation>();
  const [testState, setTestState] = useState<GameState>(); const [cursor, setCursor] = useState(0); const [testSession, setTestSession] = useState<{ base: GameState; activation: Activation; answers: string[] }>();
  const [sandbox, setSandbox] = useState<{ draft: Definition; scene: GameState }>();
  const [inlineId, setInlineId] = useState('');
  const [aiOpen,setAiOpen] = useState(false), [aiEpoch,setAiEpoch] = useState(0);
  const [aiUndo,setAiUndo] = useState<{ before:Definition; after:string }>();
  function applyAi(candidate:Definition, baseline:string) { if (!draft || aiFingerprint(draft) !== baseline) { notify('草稿已变化，请重新生成'); return; } const next = structuredClone(candidate); setAiUndo({before:structuredClone(draft),after:aiFingerprint(next)}); setDraft(next); setDirty(true); setInlineId(''); setCompileError(''); setSaveLocation(undefined); setAiEpoch(v => v+1); notify('AI 候选已应用到草稿，可整体撤销；请使用测试台验证'); }
  function undoAi() { if (!draft || !aiUndo || aiFingerprint(draft) !== aiUndo.after) { notify('应用后已有其他修改，请先撤销这些修改再撤销 AI 应用'); return; } setDraft(aiUndo.before); setDirty(true); setInlineId(''); setCompileError(''); setAiUndo(undefined); setAiEpoch(v=>v+1); }
  const [guideOpen, setGuideOpen] = useState(false);
  const [managing, setManaging] = useState(false);
  const [selection, setSelection] = useState<Set<string>>(new Set());
  const [managingBusy, setManagingBusy] = useState(false);
  const [inspection, setInspection] = useState<Inspection>();
  const [draftStatus, setDraftStatus] = useState('');
  const [watchedVariable, setWatchedVariable] = useState('');
  const [savedDrafts, setSavedDrafts] = useState<Definition[]>([]);
  useEffect(() => { void listGraphDrafts().then(setSavedDrafts).catch(() => {}); }, []);
  const editRequest = useRef(0);
  useEffect(() => {
    if (!draft || !dirty) return;
    setDraftStatus('草稿保存中…');
    const timer = setTimeout(() => { void writeGraphDraft(draft).then(() => { setDraftStatus('草稿已自动保存'); setSavedDrafts(previous => [draft, ...previous.filter(d => d.id !== draft.id)]); }).catch(error => setDraftStatus(`草稿保存失败：${String(error)}`)); }, 500);
    return () => clearTimeout(timer);
  }, [draft, dirty]);
  const pressWork = useInspectPress<HTMLButtonElement>();
  const editor = useRef<EditorHandle>(null); const importRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (initial) { setDraft({ ...structuredClone(initial), id: initial.id || newId(initial.kind), revision: initial.id ? initial.revision : 1 }); setInlineId(''); setDirty(!initial.id); setTab(faultBlockId?'effects':'properties'); } }, [initial,faultBlockId]);
  // FB-026：节点图是懒加载的，固定等 150ms 可能抓空（抓不到 ref 就等于点了「查看出错节点」什么也没选中）。
  // 改为重试到编辑器句柄出现为止。
  useEffect(()=>{if(faultBlockId&&tab==='effects'){let tries=0;const timer=setInterval(()=>{if(editor.current){clearInterval(timer);editor.current.highlight(faultBlockId);}},80);const stop=setTimeout(()=>clearInterval(timer),4000);return()=>{clearInterval(timer);clearTimeout(stop);};}},[faultBlockId,tab,draft?.id]);
  const catalog = toCatalog(library);
  const inlineReserves = draft?.kind === 'card' ? draft.inlineReserves ?? [] : [];
  const inline = inlineReserves.find(reserve => reserve.id === inlineId);
  const activeDefinition = inline ?? draft;
  const testHooks = [...new Set(activeDefinition?.scripts.map(script => script.event))];
  const selectedTestHook = testSession?.activation.hook;
  function edit(item: Definition) {
    const request = ++editRequest.current;
    setDraft(structuredClone(item)); setInlineId(''); setDirty(false); setTab('properties'); setCompileError(''); setSaveLocation(undefined); setTrace(undefined); setTestOpen(false); setDraftStatus('');
    void readGraphDraft(item.id).then(saved => { if (request === editRequest.current && saved && saved.revision >= item.revision) { setDraft(saved); setDirty(true); setDraftStatus('已恢复未完成草稿'); notify('已恢复上次未完成的草稿'); } }).catch(() => setDraftStatus('无法读取本机草稿'));
  }
  function update(patch: Partial<Definition>) { if (draft?.locked) return; editRequest.current++; setDraft(d => d ? { ...d, ...patch } as Definition : d); setDirty(true); }
  function create(kind: ContentKind) {
    if (kind === 'reserve') edit(newReserve());
    else {
      const sample = samplePack().definitions.find(d => d.kind === kind)!;
      edit({ ...structuredClone(sample), id: newId(kind), name: `我的新${kindLabels[kind]}`, author: '本地创作者', revision: 1 });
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
    if (inlineReserves.length >= 16) return;
    const reserve = newReserve();
    update({ inlineReserves: [...inlineReserves, reserve] });
    selectPage(reserve.id);
  }
  function removeInlineReserve() {
    if (!inline || !confirm(`移除「${inline.name}」及其节点？`)) return;
    update({ inlineReserves: inlineReserves.filter(reserve => reserve.id !== inline.id) });
    selectPage('');
  }
  async function copyReserveLink(reserve: ReserveDefinition) {
    try { await navigator.clipboard.writeText(reserveLinkMarkup(reserve.name, reserve.id)); notify('已复制卡文链接'); }
    catch { notify(reserveLinkMarkup(reserve.name, reserve.id)); }
  }
  function updateEffectPage(patch: Partial<Definition>) {
    editRequest.current++;
    setSaveLocation(undefined);
    setDraft(previous => {
      if (!previous) return previous;
      const next = !inline ? { ...previous, ...patch } as Definition : previous.kind === 'card'
        ? { ...previous, inlineReserves: previous.inlineReserves?.map(reserve => reserve.id === inline.id ? { ...reserve, ...patch } as ReserveDefinition : reserve) } : previous;
      return patch.effectGraph ? synchronizeCardLibrary(next, patch.effectGraph) : next;
    });
    setDirty(true);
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
      const validated = validatePack(pack); mergePack(catalog, validated, true); await savePack(validated); setDraft(validated.definitions[0]); setDirty(false); await writeGraphDraft(undefined, item.id); setSavedDrafts(previous => previous.filter(d => d.id !== item.id)); setDraftStatus('有效版本已保存'); notify('作品已保存到本地工坊');
    } catch (error) {
      if (error instanceof EffectLocationError) {
        const owner = error.location.definitionId;
        if (owner && (owner === draft.id || inlineReserves.some(reserve => reserve.id === owner))) {
          selectPage(owner === draft.id ? '' : owner);
          setTab('effects');
          setSaveLocation(error.location);
        }
      }
      notify(error instanceof Error ? error.message : '保存失败');
    } finally { setSaving(false); }
  }
  // FB-040：两条导出路径都先把包交到确认弹窗，由弹窗决定 encrypt 的真假；这里负责真正下载。
  async function exportPack(pack: ContentPack, name: string, encrypt: boolean) {
    try {
      if (!encrypt) { download(encodePack(pack), name); return true; }
      const passphrase = storedPassphrase();
      if (!passphrase) { notify('加密导出需要先在「设置」里填写作品密码，已为你打开设置页。'); openSettings(); return false; }
      download(encodePack({ ...pack, lock: await createPackLock(passphrase) }), name.replace(/\.ojpack$/, '-加密.ojpack'));
      return true;
    } catch (error) { notify(error instanceof Error ? error.message : '导出失败'); return false; }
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
  async function applyImport(pack: ContentPack, message: string) { await savePack(pack); notify(message); }
  function candidateList(pack: ContentPack, file: string, readonly: boolean): ImportCandidate[] {
    const marks = new Map(library.definitions.map(item => [item.id, item.revision]));
    // 只有一项作品的包保留整包原样：这样单文件导入仍按那份包的名字入库，与 FB-040 之前的行为一字不差。
    const whole = pack.definitions.length === 1;
    return pack.definitions.map(definition => ({
      definition,
      pack: file,
      readonly,
      whole,
      // 库里已有同 ID 作品 → 这一项会覆盖它（面板据此标出来，并默认不勾）。
      revision: marks.get(definition.id),
    }));
  }
  // FB-042：只有 1 项作品时不拦（保持 FB-040 那条单作品导入的老流程），2 项及以上才弹勾选面板。
  async function applyImportCandidates(candidates: ImportCandidate[], message = '') {
    if (candidates.length > 1) { setImportCandidates(candidates); return; }
    const [only] = candidates;
    if (!only) { notify('没有可导入的作品'); return; }
    const name = only.definition.name;
    await applyImport({ format: 'orange-forge', version: CONTENT_VERSION, name, definitions: [only.definition] },
      message || (only.readonly
        ? `已只读导入「${name}」的 1 项内容：不能编辑、复制或导出，但可以删除，也会被同 ID 的新版本覆盖`
        : `已导入「${name}」的 1 项内容`));
  }
  // FB-042：「导入内容包」现在可一次选多份。带原作者密码的包照旧先走解锁面板，
  // 解出来（或只读导入）的作品同样进这份候选清单；解不开的包逐个报错，其余照常继续。
  async function importFiles(files?: FileList) {
    const chosen = [...(files ?? [])];
    if (!chosen.length) return;
    const candidates: ImportCandidate[] = [];
    let failure = '';
    for (const file of chosen) {
      try {
        const pack = decodePack(new Uint8Array(await file.arrayBuffer()));
        if (pack.lock) { setPendingImport({ pack, file: file.name }); setLockPassword(''); setLockError(''); continue; }
        candidates.push(...candidateList(pack, file.name, false));
      } catch (error) { failure = error instanceof Error ? error.message : '导入失败'; }
    }
    if (importRef.current) importRef.current.value = '';
    if (failure) notify(failure);
    if (candidates.length === 1 && candidates[0].whole) {
      // 一份文件、一件作品：走原来的整包导入（包名照旧，只有多项时才改用作品名）。
      const pack = { format: 'orange-forge' as const, version: CONTENT_VERSION, name: candidates[0].definition.name, definitions: [candidates[0].definition] };
      await applyImport(pack, `已导入「${pack.name}」的 1 项内容`);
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
      ? `已只读导入「${pack.name}」的 ${pack.definitions.length} 项内容：不能编辑、复制或导出，但可以删除，也会被同 ID 的新版本覆盖`
      : `已导入「${pack.name}」的 ${pack.definitions.length} 项内容（密码正确，可编辑）`;
    if (!readonly) {
      if (!lockPassword.trim()) { setLockError('请输入内容包密码；不知道密码可以选「只读导入」。'); return; }
      if (!await verifyPackLock(lock, lockPassword)) { setLockError('密码不正确，请重新输入；不知道密码可以选「只读导入」。'); return; }
    }
    const unlocked = readonly ? readOnlyImport(pack) : unlockedImport(pack);
    setPendingImport(undefined); setLockPassword(''); setLockError('');
    // FB-042：密码包解出来的作品也要能挑，不再整批直接落库（只有一项时仍是老的一步导入）。
    const merged = mergeImportCandidates(candidateList(unlocked, file, readonly));
    if (merged.length > 1) setImportCandidates(merged);
    else await applyImportCandidates(merged, message);
  }
  // FB-042：面板确认 → 把选中的作品合成一个包一次性入库（服务端 mergePack 按 id 覆盖）。
  async function confirmImportSelection(definitions: Definition[], summary: ImportSummary) {
    const candidates = importCandidates ?? [];
    setImportCandidates(undefined);
    const pack = { format: 'orange-forge' as const, version: CONTENT_VERSION, name: `导入所选（${summary.total} 项）`, definitions };
    const skipped = candidates.length - summary.total;
    const parts = [`已导入 ${summary.total} 项作品`];
    if (summary.overwritten) parts.push(`覆盖 ${summary.overwritten} 项同 ID 作品`);
    if (summary.readonly) parts.push(`${summary.readonly} 项为只读（能用能删，不能编辑复制导出）`);
    if (skipped > 0) parts.push(`另有 ${skipped} 项未勾选、没有导入`);
    await applyImport(pack, `${parts.join('，')}。`);
  }
  async function imageFile(file?: File) {
    if (!file || !draft) return;
    if (!['image/png','image/jpeg','image/webp','image/gif'].includes(file.type) || file.size > 16 * 1024 * 1024) { notify('请使用小于 16 MiB 的 PNG、JPEG、WebP 或 GIF 图片'); return; }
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
      if (image.length > 100_000) throw new Error('图片细节较多，请选择更简单的图片'); update({ image });
      notify(`已压缩为 ${canvas.width} × ${canvas.height} WebP，约 ${(image.length * .75 / 1024).toFixed(1)} KiB（原图 ${(file.size/1024).toFixed(0)} KiB）`);
    } catch (error) { notify(error instanceof Error ? error.message : '图片读取失败'); }
  }
  function openSandbox() {
    if (!draft || !activeDefinition || compileError) return;
    try {
      const pack = validatePack({ format: 'orange-forge', version: CONTENT_VERSION, name: draft.name, definitions: [draft] });
      const merged = mergePack(catalog, pack, true);
      const map = draft.kind === 'map' ? merged.maps[draft.id] : Object.values(merged.maps)[0];
      setSandbox({ draft: activeDefinition, scene: initialScene(merged, activeDefinition, map.id, Number(Object.keys(map.spawns)[0])) });
    } catch (error) { notify((error as Error).message); }
  }
  function test(hook?: Hook) {
    if (!draft || !activeDefinition || compileError) { notify(compileError || '请先选择作品'); return; }
    const event = hook && testHooks.includes(hook) ? hook : testHooks[0];
    if (!event) { notify('请先添加事件入口。常驻修正可在对局沙盒查看。'); return; }
    try {
      const pack: ContentPack = { format: 'orange-forge', version: 1, name: '测试', definitions: [draft] };
      const merged = mergePack(catalog, validatePack(pack), true); const clean = structuredClone(merged);
      for (const d of definitions(clean)) d.scripts = [];
      const character = Object.values(clean.characters).find(c => c.role === 'player')!;
      const mapId = draft.kind === 'map' ? draft.id : Object.keys(clean.maps)[0];
      const seats = Math.min(...Object.keys(clean.maps[mapId].spawns).map(Number));
      const deck = defaultDeck(clean);
      const setups = Array.from({ length: seats }, (_, index) => ({
        id: index === 0 ? 'test-self' : `cpu-${index + 1}`, name: index === 0 ? '你' : `CPU ${index + 1}`,
        characterId: index === 0 && draft.kind === 'character' && draft.role === 'player' ? draft.id : character.id,
        deck, cpu: index !== 0,
      }));
      const base = createGame(clean, mapId, setups, seed, 'workshop-test');
      base.catalog = merged; base.pending = undefined; base.tasks = []; base.players[0].hp = Math.max(1, asNumber(base.players[0].hp) - 2); base.players[0].stars = 100;
      const other = base.players[1].id;
      const self = activeDefinition.kind === 'character' && activeDefinition.role !== 'player'
        ? base.npcs.find(npc => npc.characterId === activeDefinition.id)?.id ?? 'test-opponent' : 'test-self';
      if (self === 'test-opponent' && activeDefinition.kind === 'character') {
        base.npcs.push({ id: self, characterId: activeDefinition.id, hp: activeDefinition.hp, stars: activeDefinition.stars, boss: activeDefinition.role === 'boss', statuses: [], defeats: 0 });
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
      }
      if (event === 'afterBattle') delete base.battle;
      if (activeDefinition.kind === 'reserve') {
        grantReserve(base, activeDefinition, self, 3, 1);
        activation.context.reserveInstanceId = base.reserves![0].id;
      }
      const session = { base, activation, answers: [] as string[] };
      if (tab !== 'effects') setInlineId('');
      setTestSession(session); runTest(session); setTestOpen(true); setTab('effects');
    } catch (error) { notify(error instanceof Error ? error.message : '测试失败'); }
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
    if (action === 'delete' && !confirm(`删除选中的 ${count} 项作品？\n${selectedWorks.slice(0, 8).map(item => item.name).join('、')}${count > 8 ? '…' : ''}`)) return;
    setManagingBusy(true);
    try {
      if (action === 'copy') {
        // FB-040：只读作品不能被复制。
        const copies = withoutReadOnly(selectedWorks).kept;
        if (!copies.length) { notify('选中的都是只读作品，不能复制'); setSelection(new Set()); setManagingBusy(false); return; }
        await savePack({ format: 'orange-forge', version: CONTENT_VERSION, name: '批量复制', definitions: copyDefinitions(copies) });
      } else {
        await deleteWorks(selectedWorks.map(item => item.id));
      }
      setSelection(new Set());
      notify(`已${action === 'copy' ? '复制' : '删除'} ${count} 项作品`);
    } catch (error) { notify(error instanceof Error ? error.message : '操作失败'); }
    finally { setManagingBusy(false); }
  }
  if (sandbox) return <GameSandbox draft={sandbox.draft} initial={sandbox.scene} close={() => setSandbox(undefined)} onFault={(sourceId, blockId) => {
    // FB-026：沙盒里点「查看出错节点」→ 返回编辑、切到效果页，并把位置交给节点图去选中。
    // 走 saveLocation 而不是定时器：节点图是懒加载的，挂载时机不固定，等 ref 会偶发抓空。
    setSandbox(undefined);
    const inlineOwner = !!draft && draft.kind === 'card' && (draft.inlineReserves ?? []).some(reserve => reserve.id === sourceId);
    // 出错来自别的作品（内置卡 / 地图事件 / 储备）时顺带切过去；当前有未保存改动则不切，免得吞掉草稿。
    const other = sourceId !== draft?.id && !inlineOwner ? library.definitions.find(item => item.id === sourceId) : undefined;
    const switched = !!other && !dirty;
    if (switched && other) edit(other); else selectPage(inlineOwner ? sourceId : '');
    setTab('effects');
    setSaveLocation({ definitionId: sourceId, blockId });
    setCompileError('');
    if (!blockId) notify('已返回编辑，本次错误没有记录到具体节点。');
    else if (switched && other) notify(`出错来自「${other.name}」，已切到该作品并定位出错节点 ${blockId}`);
    else if (inlineOwner || sourceId === draft?.id) notify(`已返回编辑并定位出错节点 ${blockId}`);
    else notify(`出错节点 ${blockId} 属于「${other?.name ?? sourceId}」，当前作品有未保存的修改，未自动切换。`);
  }} />;
  if (draft) return <div className={`workshop-editor ${draft.locked ? 'is-locked' : ''} `}><div className="editor-header"><div><button className="icon-button" onClick={() => { if (dirty && !confirm('有尚未保存的修改，仍要返回作品库吗？')) return; setDraft(undefined); }} aria-label="返回作品库"><ArrowLeft size={20} /></button><div><h1>{draft.name}<span className="editor-state">{draft.locked ? '只读' : dirty ? (draftStatus || '未保存') : '已保存'}</span></h1></div></div><div className="inline-actions"><button className="button secondary" disabled={!!draft.locked} title={draft.locked ? '只读导入的作品不能复制' : undefined} onClick={() => { edit(copyDefinitions([draft])[0]); setDirty(true); }}><Copy size={16} />复制</button><button className="button secondary" onClick={() => test()} disabled={!!compileError}><FlaskConical size={16} />调试节点</button><button className="button secondary" onClick={openSandbox} disabled={!!compileError}>对局沙盒</button><button className="button primary" disabled={saving || !!draft.locked} title={draft.locked ? '只读导入的作品不能编辑' : undefined} onClick={save}><Save size={16} />{saving ? '保存中…' : '保存作品'}</button></div></div>
    {draft.locked && <p className="lock-notice" role="status">这是只读导入的作品：不能编辑、复制或导出，但可以删除。想改的人请用「加密导出」重新给你一份，或者导入相同 ID 的新版本覆盖它。<button className="text-button" onClick={() => { setDraft(undefined); }}>返回作品库</button></p>}<div className="editor-tabs"><button className={tab === 'properties' ? 'active' : ''} onClick={() => setTab('properties')}>{draft.kind === 'map' ? '棋盘与属性' : '作品属性'}</button><button className={tab === 'effects' ? 'active' : ''} onClick={() => setTab('effects')}>效果节点 <span>{draft.scripts?.length ?? 0}</span></button><span className="subtle">{draft.id} · r{draft.revision}</span><button type="button" className="block-guide-button" onClick={() => setGuideOpen(true)} aria-label="节点指南" title="节点指南"><CircleHelp size={18} /></button></div>{guideOpen && <GraphGuide close={() => setGuideOpen(false)} />}
    <div className={(draft.kind === 'card' || draft.kind === 'character') ? 'card-editor-layout' : undefined}><div className="editor-main">{tab === 'properties' ? <div className={`editor-properties ${draft.kind === 'map' ? 'map-properties' : ''}`}><section className="panel property-form"><div className="section-heading"><h2>基本信息</h2></div><label>作品名称<input value={draft.name} maxLength={80} onChange={e => update({ name: e.target.value })} /></label><label>创作者<input value={draft.author} maxLength={80} onChange={e => update({ author: e.target.value })} /></label><label>作者说明<textarea rows={3} value={draft.description} maxLength={2000} onChange={e => update({ description: e.target.value })} /></label><TagEditor tags={draft.tags ?? []} onChange={tags => update({ tags })} /><small className="subtle">标签供效果节点判断（读取对象属性 → 包含）与作品库筛选使用，规则上没有额外含义；最多 16 个、每个 24 字。&nbsp;可用 <code>[显示文字](card:卡片ID)</code>、<code>[显示文字](character:角色ID)</code>、<code>[显示文字](map:地图ID)</code>、<code>[显示文字](reserve:储备ID)</code> 在明细里生成跳转链接；「查找作品 ID」面板可复制。</small>
      {draft.kind === 'card' && <><div className="form-columns"><label>卡片类型<select value={draft.cardType} onChange={e => update({ cardType: e.target.value as 'boost' })}>{Object.keys(CARD_LABELS).map(id => <option key={id} value={id}>{cardTypeLabel({ cardType: id as keyof typeof CARD_LABELS, hyper: draft.hyper })}</option>)}</select></label><NumberField label="使用费用（星星）" value={draft.cost} min={0} max={1000000} onChange={cost => update({ cost })} /><NumberField label="最低使用等级" value={draft.level} min={1} max={5} onChange={level => update({ level })} /><NumberField label="卡组携带上限" value={draft.maxCopies} min={0} max={10} onChange={maxCopies => update({ maxCopies })} /></div><label className="checkbox-label"><input type="checkbox" checked={draft.hyper} onChange={e => update({ hyper: e.target.checked, maxCopies: e.target.checked ? 0 : 3 })} />角色 Hyper 卡（从公共牌堆中的空白 Hyper 卡转换）</label></>}
      {draft.kind === 'reserve' && <div className="form-columns">
        <label>重复获得<select value={draft.stacking} onChange={event => update({ stacking: event.target.value as ReserveDefinition['stacking'] })}><option value="cross">交叉型（各自计时）</option><option value="stack">堆叠型（刷新时间并增加叠层）</option></select></label>
        <label>计时单位<select value={draft.unit} onChange={event => update({ unit: event.target.value as DurationUnit })}>{Object.entries(DURATION_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
      </div>}
      {draft.kind === 'character' && <><label>角色用途<select value={draft.role} onChange={e => update({ role: e.target.value as 'player' })}><option value="player">玩家角色</option><option value="wild">野怪</option><option value="boss">Boss</option></select></label><div className="form-columns character-attributes">{(['hp','handKeep','cardUses','atk','def','evd','rec','stars'] as const).map(key => key === 'hp' || key === 'stars' || key === 'handKeep' || key === 'cardUses' ? <NumberField key={key} label={key === 'stars' ? '初始星星' : STAT_LABELS[key]} hint={key === 'cardUses' ? '自己回合移动前可使用卡片的次数（默认 1，战斗卡另限每窗口一张、不受影响）' : key === 'handKeep' ? '回合结束可保留的手牌张数' : undefined} value={draft[key]} min={key === 'hp' || key === 'handKeep' || key === 'cardUses' ? 1 : 0} max={key === 'handKeep' ? 256 : key === 'cardUses' ? 64 : 1000000} onChange={value => update({ [key]: value })} /> : <CharacterAttributeField key={key} label={STAT_LABELS[key]} value={draft[key]} min={key === 'rec' ? 1 : -1000000} onChange={value => update({ [key]: value })} />)}</div>{draft.role === 'player' && <label>角色 Hyper 卡<select value={draft.hyperId ?? ''} onChange={e => update({ hyperId: e.target.value })}><option value="">请选择专属卡</option>{Object.values(catalog.cards).filter(c => c.hyper).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}</>}
      {draft.kind === 'map' && <><label>遭遇野怪（多选）<select multiple value={draft.wildIds} onChange={e => update({ wildIds: [...e.target.selectedOptions].map(o => o.value) })}>{Object.values(catalog.characters).filter(c => c.role === 'wild').map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label><label>Boss<select value={draft.bossId} onChange={e => update({ bossId: e.target.value })}>{Object.values(catalog.characters).filter(c => c.role === 'boss').map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label><div className="section-heading"><h3>场地事件</h3></div><div className="event-checkboxes">{Object.entries(FIELD_LABELS).map(([id, name]) => <label className="checkbox-label" key={id}><input type="checkbox" checked={draft.events.includes(id as FieldEvent)} onChange={e => update({ events: e.target.checked ? [...draft.events, id as FieldEvent] : draft.events.filter(v => v !== id) })} />{name}</label>)}</div>{draft.events.includes('mineLayer') && <label>布雷使用的陷阱<select value={draft.mineCardId ?? ''} onChange={e => update({ mineCardId: e.target.value })}><option value="">请选择陷阱</option>{Object.values(catalog.cards).filter(c => c.cardType === 'trap').map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}</>}
      {draft.kind === 'map' && draft.events.includes('spores') && <label>孢子拾取卡片 ID（英文逗号分隔）<input value={draft.sporeCardIds?.join(',') ?? ''} onChange={e => update({ sporeCardIds: e.target.value.split(',').map(v => v.trim()).filter(Boolean) })} placeholder="seed-pocket,seed-rest" /></label>}<details className="effect-text-preview"><summary>节点生成的效果文本</summary><pre className="generated-effect">{effectText(draft.scripts, draft.kind === 'card' ? draft.cardType : undefined, passiveProgram(draft), draft.effectGraph)}</pre></details><div className="image-control"><label className="button secondary"><ImagePlus size={16} />导入图片<input hidden type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={e => void imageFile(e.target.files?.[0])} /></label>{draft.image && <button className="text-button" onClick={() => update({ image: undefined })}>移除图片</button>}<small>可选 · {draft.kind === 'card' || draft.kind === 'character' ? '压缩为正方形 WebP' : '压缩为小尺寸 WebP'}</small></div></section>
      {draft.kind === 'map' ? <MapEditor map={draft} onChange={patch => update(patch)} /> : null}
    </div> : null}{(tab === 'effects' || compileError) && <div style={tab === 'effects' ? undefined : { display: 'none' }} className={`effects-layout ${testOpen ? 'with-test' : ''}`}><div className="effects-main">
      {draft.kind === 'card' && <section className="inline-reserve-editor" aria-label="卡内储备效果">
        <div className="inline-actions">
          <label>节点页面<select value={inline?.id ?? ''} onChange={event => selectPage(event.target.value)}>
            <option value="">卡片效果</option>
            {inlineReserves.map(reserve => <option key={reserve.id} value={reserve.id}>{reserve.name || '未命名储备效果'}</option>)}
          </select></label>
          <button className="button secondary" disabled={!!compileError || inlineReserves.length >= 16} onClick={addInlineReserve}>新建卡内储备效果</button>
        </div>
        {inline && <>
          <div className="form-columns">
            <label>储备效果名称<input value={inline.name} maxLength={80} onChange={event => updateEffectPage({ name: event.target.value })} /></label>
            <label>重复获得<select value={inline.stacking} onChange={event => updateEffectPage({ stacking: event.target.value as ReserveDefinition['stacking'] })}>
              <option value="cross">交叉型</option><option value="stack">堆叠型</option>
            </select></label>
            <label>计时单位<select value={inline.unit} onChange={event => updateEffectPage({ unit: event.target.value as DurationUnit })}>
              {Object.entries(DURATION_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select></label>
          </div>
          <label>储备效果说明<textarea rows={2} maxLength={2000} value={inline.description} onChange={event => updateEffectPage({ description: event.target.value })} /></label>
          <div className="inline-actions"><code>{inline.id}</code><button className="button secondary" onClick={() => void copyReserveLink(inline)}>复制卡文链接</button><button className="text-button danger" onClick={removeInlineReserve}>移除储备效果</button></div>
        </>}
      </section>}
      <button className="button secondary" onClick={() => setAiOpen(true)}>AI 编写</button>{aiUndo && aiUndo.before.id === draft.id && <button className="button secondary" onClick={undoAi}>撤销 AI 应用</button>}<AiComposer key={draft.id} definition={draft} catalog={catalog} open={aiOpen} close={() => setAiOpen(false)} apply={applyAi} /><div className="effects-tip">从对象端口查找属性和操作；执行线决定顺序，数据线提供参数。未完成的连接可以保存为草稿。</div><ReferenceBrowser catalog={catalog} draft={draft} notify={notify} /><EffectEditor key={aiEpoch} catalog={catalog} ref={editor} definition={activeDefinition!} readOnly={!!draft.locked} onChange={updateEffectPage} saveLocation={saveLocation} errorMessage={compileError} onError={(message, blockId) => { setCompileError(message); setCompileBlockId(blockId); }} /><div className="effects-footer"><span>{activeDefinition!.scripts?.length ?? 0} 个事件 · {JSON.stringify(activeDefinition!.scripts ?? []).length} 字节脚本</span><span>执行预算 10,000 步 · 无任意代码执行</span></div></div>{testOpen && <aside className="test-panel"><div className="section-heading"><h3><FlaskConical size={17} />效果测试台</h3><button className="icon-button" onClick={() => setTestOpen(false)} aria-label="关闭测试台"><X size={16} /></button></div><NumberField label="固定随机种子" value={seed} min={0} max={4294967295} onChange={setSeed} /><label>触发事件<select value={selectedTestHook && testHooks.includes(selectedTestHook) ? selectedTestHook : testHooks[0] ?? ''} onChange={e => test(e.target.value as Hook)}>{testHooks.map(id => <option value={id} key={id}>{id === 'onPlay' ? cardActivationLabel(activeDefinition!.kind === 'card' ? activeDefinition!.cardType : undefined) : HOOK_LABELS[id]}</option>)}</select></label><button className="button secondary wide" disabled={!testHooks.length} onClick={() => test(testSession?.activation.hook)}><Play size={15} />重新运行</button>{trace && <><div className={`test-result ${trace.error ? 'error' : ''}`}><strong>{trace.error ? '效果已隔离' : trace.waiting ? '等待选择' : trace.steps.length ? '效果执行完成' : '当前场景未执行节点'}</strong><span>{trace.operations} / 10,000 步</span>{trace.error && <p>{trace.error}<br />节点：{trace.blockId ?? '未知'}</p>}</div>{testState?.pending?.kind === 'effect' && <div className="test-choices"><p>{testState.pending.label}</p>{testState.pending.options.map(o => <button className="button secondary" key={o.value} onClick={() => testAnswer(o.value)}>{o.label}</button>)}</div>}<div className="trace-controls"><button className="button secondary" disabled={cursor <= 0} onClick={() => step(cursor-1)}>上一步</button><span>{trace.steps.length ? cursor+1 : 0} / {trace.steps.length}</span><button className="button secondary" disabled={cursor >= trace.steps.length-1} onClick={() => step(cursor+1)}><SkipForward size={14} />下一步</button></div><div className="trace-controls"><button className="button secondary" onClick={() => step(cursor + 1)}>进入子图</button><button className="button secondary" onClick={stepOver}>跳过子图</button></div><label>监视变量<select value={watchedVariable} onChange={e => setWatchedVariable(e.target.value)}><option value="">选择变量</option>{activeDefinition?.effectGraph?.variables.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}</select></label>{watchedVariable && <pre>{JSON.stringify(trace.steps[cursor]?.variables[watchedVariable] ?? null, null, 2)}</pre>}<h4>当前节点</h4><code>{trace.steps[cursor]?.op ?? '—'}<br />{trace.steps[cursor]?.blockId ?? ''}</code><h4>节点输入 / 输出</h4><pre>{JSON.stringify(trace.steps[cursor]?.graph ?? {}, null, 2)}</pre><h4>变量快照</h4><pre>{JSON.stringify(trace.steps[cursor]?.variables ?? {}, (key, value) => key && isInfinite(value) ? displayValue(value) : value, 2)}</pre><h4>结算后的模拟玩家</h4>{testState?.players.map(p => <div className="test-player" key={p.id}><strong>{p.name}</strong><span>HP {displayValue(p.hp)} · ✦ {displayValue(p.stars)} · 手牌 {p.hand.length}</span></div>)}</>}</aside>}</div>}</div>{tab === 'properties' && draft.kind === 'card' && <aside className="panel live-card-preview" aria-label="对局卡面预览"><h2>对局卡面预览</h2><HandCard card={draft} aria-disabled="true" tabIndex={-1} /></aside>}{tab === 'properties' && draft.kind === 'character' && <aside className="panel live-card-preview" aria-label="角色卡面预览"><h2>角色卡面预览</h2><CharacterCard character={draft} /></aside>}</div>
  </div>;
  return <div className="page-inner workshop-page"><div className="page-heading"><div><h1>内容工坊</h1></div><div className="inline-actions">
    <button className="button secondary" type="button" disabled={managingBusy} aria-pressed={managing} onClick={() => {
      setManaging(!managing);
      setSelection(new Set());
    }}>{managing ? '退出管理' : '管理作品'}</button>
    <button className="button secondary" onClick={() => importRef.current?.click()}><Upload size={16} />导入内容包</button><button className="button secondary" onClick={() => offerExport(library, '我的工坊.ojpack', 0)}><Download size={16} />导出工坊</button></div></div><input ref={importRef} type="file" accept=".ojpack,.zip,.json" multiple hidden onChange={e => void importFiles(e.target.files ?? undefined)} />{library.migrationIssues?.map(issue => <p role="alert" key={issue.id}>作品 {issue.id} 转换失败，原数据已保留：{issue.message}</p>)}<div className="workshop-create-strip"><button className="button secondary" onClick={() => create('card')}><Plus size={16} />新卡片</button><button className="button secondary" onClick={() => create('character')}><Plus size={16} />新角色</button><button className="button secondary" onClick={() => create('map')}><Plus size={16} />新地图</button><button className="button secondary" onClick={() => create('reserve')}><Plus size={16} />新储备效果</button></div>{savedDrafts.length > 0 && <section className="panel draft-list"><h2>未完成草稿</h2>{savedDrafts.map(saved => <div key={saved.id}><button className="button secondary" onClick={() => edit(saved)}>继续草稿 · {saved.name}</button><button className="text-button" onClick={() => { void writeGraphDraft(undefined, saved.id).then(() => setSavedDrafts(previous => previous.filter(d => d.id !== saved.id))); }}>移除草稿</button></div>)}</section>}<div className="workshop-filter"><div className="tabs">{(['all','card','character','map','reserve'] as const).map(k => <button key={k} className={filter === k ? 'active' : ''} onClick={() => setFilter(k)}>{({ all: '全部作品', ...kindLabels })[k]} <span>{library.definitions.filter(d => k === 'all' || d.kind === k).length}</span></button>)}</div><label className="search-box"><Search size={16} /><input placeholder="搜索作品" value={query} onChange={e => setQuery(e.target.value)} /></label><button type="button" className={`button secondary work-filter-open ${filterConditionCount ? 'is-active' : ''}`} aria-haspopup="dialog" aria-expanded={filterOpen} title="按名称、作者（卡片标签页还有卡片类型、等级、星星）排序，并按卡片属性与标签筛选" onClick={() => setFilterOpen(open => !open)}>排序 · 筛选{filterConditionCount ? <span>{filterConditionCount}</span> : ''}</button></div>
    {managing && <section className="inline-actions work-management" aria-label="批量管理">
      <button className="button secondary" disabled={managingBusy || !filtered.length} onClick={() => toggleSelection(filtered.map(item => item.id), !allVisibleSelected)}>{allVisibleSelected ? '取消选择当前结果' : '选择当前结果'}</button>
      <span aria-live="polite">已选 {selectedWorks.length} 项</span>
      <button className="button secondary" disabled={managingBusy || !selectedWorks.length} onClick={() => setSelection(new Set())}>清空选择</button>
      <button className="button secondary" disabled={managingBusy || !selectedWorks.length} onClick={() => {
        // FB-011：把选中的作品打包成单个 .ojpack 文件，导入端可直接读取（按编号合并进内容库）。
        // FB-040：只读作品不能被单独导出，先排除掉再打包。
        const { kept, skipped } = withoutReadOnly(selectedWorks);
        if (!kept.length) { notify(skipped ? `选中的 ${skipped} 项都是只读作品，不能导出` : '没有选中作品'); return; }
        offerExport({ format: 'orange-forge', version: CONTENT_VERSION, name: `作品导出（${kept.length} 项）`, definitions: kept }, `作品导出（${kept.length} 项）.ojpack`, skipped, `已导出所选 ${kept.length} 项作品${skipped ? `（跳过 ${skipped} 项只读作品）` : ''}，可在任意端用「导入内容包」读取`);
      }}><Download size={16} />导出所选</button>
      <button className="button secondary" disabled={managingBusy || !selectedWorks.length} onClick={() => void manageWorks('copy')}><Copy size={16} />复制所选</button>
      <button className="button secondary danger" disabled={managingBusy || !selectedWorks.length} onClick={() => void manageWorks('delete')}><Trash2 size={16} />删除所选</button>
    </section>}
    <div className="workshop-grid">{filtered.map(item => <button className="work-card" key={item.id} title={managing ? undefined : '长按查看明细'} disabled={managingBusy}
      aria-pressed={managing ? selection.has(item.id) : undefined}
      {...(managing ? {} : pressWork(() => setInspection(inspectDefinition(item))))}
      onClick={() => managing ? toggleSelection([item.id], !selection.has(item.id)) : edit(item)}><div className="work-card-info"><span className="small-label">{item.kind === 'card' ? `${cardTypeLabel(item)}卡片` : item.kind === 'map' ? '自定义地图' : item.kind === 'reserve' ? '储备效果' : ({ player: '玩家角色', wild: '野怪', boss: 'Boss' })[item.role]}<span>r{item.revision}</span></span><h3>{item.name}{item.locked && <span className="work-lock-badge" title="只读导入的作品，不能编辑、复制或导出">只读</span>}</h3>{item.kind !== 'map' && !!item.tags?.length && <span className="tag-chips">{item.tags.map(tag => <em key={tag}>#{tag}</em>)}</span>}<div className="work-card-footer"><span>{item.author}</span><span>{managing ? (selection.has(item.id) ? <><CheckSquare size={16} />已选择</> : <><Square size={16} />选择</>) : <>打开编辑 <ArrowRight size={14} /></>}</span></div></div></button>)}{!filtered.length && <div className="empty-state"><p>没有匹配的作品。</p></div>}</div>{pendingImport && <div className="import-lock-scrim"><div className="import-lock-panel" role="dialog" aria-modal="true" aria-label="内容包密码">
    <h2>这份内容包设了原作者密码</h2>
    <p>「{pendingImport.file}」里的 {pendingImport.pack.name} 共 {pendingImport.pack.definitions.length} 项作品。密码正确就能照常编辑；不知道密码可以只读导入，导入后能使用、能删除，但不能编辑、复制或导出。解出来的作品接着会让你挑要导入哪几项。</p>
    <label>内容包密码<input type="password" aria-label="内容包密码" value={lockPassword} placeholder="输入原作者告知的密码" onChange={event => { setLockPassword(event.target.value); setLockError(''); }} onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) void confirmImportLock(false); }} /></label>
    {!!lockError && <p role="alert">{lockError}</p>}
    <div className="inline-actions"><button className="button primary" onClick={() => void confirmImportLock(false)}>解锁并导入</button><button className="button secondary" onClick={() => void confirmImportLock(true)}>只读导入</button><button className="button secondary" onClick={() => { setPendingImport(undefined); setLockPassword(''); setLockError(''); }}>取消</button></div>
  </div></div>}{pendingExport && <div className="import-lock-scrim"><div className="import-lock-panel export-choice-panel" role="dialog" aria-modal="true" aria-label="导出方式">
    <h2>导出「{pendingExport.pack.name}」</h2>
    <p>{pendingExport.pack.definitions.length} 项作品会被写进一个 .ojpack 文件。{pendingExport.skipped > 0 && `已跳过 ${pendingExport.skipped} 项只读作品（只读作品不能被单独导出）。`}</p>
    <div className="inline-actions">
      <button className="button primary" onClick={() => void finishExport(false)}>直接导出</button>
      <button className="button secondary" disabled={!pendingExport.hasPassphrase} title={pendingExport.hasPassphrase ? undefined : '先在「设置」里填写作品密码'} onClick={() => void finishExport(true)}>加密导出</button>
    </div>
    <p className="subtle">加密导出会把「设置」里的作品密码写成一道口令放进包里：对方导入时要输这道密码才能编辑，不知道密码可以只读导入（能用、能删，但不能编辑、复制或导出）。这不是加密，包里的内容仍是明文。</p>
    {!pendingExport.hasPassphrase && <p role="status" className="export-choice-need">这台浏览器还没设置作品密码，所以现在只能直接导出。<button className="text-button" onClick={() => { setPendingExport(undefined); openSettings(); }}>去设置</button></p>}
    <div className="inline-actions"><button className="button secondary" onClick={() => setPendingExport(undefined)}>取消</button></div>
  </div></div>}{filterOpen && <WorkshopFilters kind={filter} options={filterOptions} sort={sort} filter={workFilter}
    onSort={setSort} onFilter={setWorkFilter} close={() => setFilterOpen(false)}
    clear={() => { setSort(null); setWorkFilter(EMPTY_WORK_FILTER); }} />}{importCandidates && <ImportPicker candidates={importCandidates} close={() => setImportCandidates(undefined)} confirm={(definitions, summary) => void confirmImportSelection(definitions, summary)} />}{inspection && <ContentDetails item={inspection} catalog={catalog} close={() => setInspection(undefined)} />}</div>;
}
function NumberField({ label, hint, value, min, max, onChange }: { label: string; hint?: string; value: number | null; min: number; max: number; onChange: (n: number) => void }) { return <label title={hint}>{label}<input type="number" min={min} max={max} step={1} value={value ?? ''} disabled={value === null} onChange={e => { const n = Number(e.target.value); if (Number.isFinite(n)) onChange(Math.min(max, Math.max(min, Math.trunc(n)))); }} /></label>; }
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

function MapEditor({ map, onChange }: { map: MapDefinition; onChange: (patch: Partial<MapDefinition>) => void }) {
  const [selected, setSelected] = useState<string | undefined>(map.panels[0]?.id); const [tool, setTool] = useState<'select' | 'connect'>('select'); const [profile, setProfile] = useState('4');
  const panel = map.panels.find(p => p.id === selected);
  const [guideOpen, setGuideOpen] = useState(false);
  const [inspection, setInspection] = useState<Inspection>();
  function select(id: string) {
    if (tool === 'connect' && selected && selected !== id) { onChange({ panels: map.panels.map(p => p.id === selected ? { ...p, exits: [...new Set([...p.exits, id])] } : p) }); setTool('select'); }
    else setSelected(id);
  }
  function add() { const id = `tile-${crypto.randomUUID().slice(0,6)}`; onChange({ panels: [...map.panels, { id, x: 380, y: 300, type: 'neutral', exits: [selected ?? map.panels[0].id] }] }); setSelected(id); }
  function remove() { if (!panel || map.panels.length <= 4) return; onChange({ panels: map.panels.filter(p => p.id !== selected).map(p => ({ ...p, exits: p.exits.filter(id => id !== selected) })), spawns: Object.fromEntries(Object.entries(map.spawns).filter(([,v]) => !v.includes(selected!))) }); setSelected(map.panels.find(p => p.id !== selected)?.id); }
  return <section className="panel map-editor"><div className="map-tools"><button className={`button ${tool === 'select' ? 'active-tool' : 'secondary'}`} onClick={() => setTool('select')}><MousePointer2 size={15} />选择 / 拖动</button><button className={`button ${tool === 'connect' ? 'active-tool' : 'secondary'}`} onClick={() => setTool('connect')}><Link2 size={15} />连接路线</button><button className="button secondary" onClick={add} disabled={map.panels.length >= 256}><Plus size={15} />添加格子</button><span className="subtle">{map.panels.length} 格</span></div><div className="map-editor-canvas"><Board map={map} onInspect={(panel, type) => setInspection(inspectPanel(map, panel, type))} selected={selected} onSelect={select} onMove={tool === 'select' ? (id,x,y) => onChange({ panels: map.panels.map(p => p.id === id ? { ...p, x, y } : p) }) : undefined} showIds /></div><div className="map-panel-inspector">{panel && <><div className="form-columns"><label>当前格子<input readOnly value={panel.id} /></label><label>格子类型<select value={panel.type} onChange={e => onChange({ panels: map.panels.map(p => p.id === selected ? { ...p, type: e.target.value as PanelType } : p) })}>{panelTypes.map(t => <option key={t} value={t}>{PANEL_LABELS[t]}</option>)}</select></label></div><div className="form-columns"><label>传送节点分组<select value={panel.warpGroup ?? 0} disabled={panel.type !== 'warpNode'} onChange={e => onChange({ panels: map.panels.map(p => p.id === selected ? { ...p, warpGroup: Number(e.target.value) } : p) })}>{[0,1,2,3].map(n => <option key={n} value={n}>第 {n+1} 组</option>)}</select></label><label className="checkbox-label"><input type="checkbox" checked={panel.multiplier === 2} onChange={e => onChange({ panels: map.panels.map(p => p.id === selected ? { ...p, multiplier: e.target.checked ? 2 : 1 } : p) })} />双倍效果格（×2）</label></div><div className="exits-list"><strong>出口</strong>{panel.exits.map(id => <span key={id}>{id}<button onClick={() => onChange({ panels: map.panels.map(p => p.id === selected ? { ...p, exits: p.exits.filter(v => v !== id) } : p) })} aria-label={`移除到${id}的路线`}><X size={12} /></button></span>)}<button className="text-button danger" onClick={remove}><Trash2 size={14} />删除格子</button></div></>}<div className="spawn-config"><label>出生点配置<select value={profile} onChange={e => setProfile(e.target.value)}>{[4,5,6,7,8].map(n => <option key={n} value={n}>{n} 人</option>)}</select></label><label>格子 ID（英文逗号分隔，按座位顺序）<input value={map.spawns[profile]?.join(',') ?? ''} onChange={e => { const ids = e.target.value.split(',').map(v => v.trim()); onChange({ spawns: e.target.value.trim() ? { ...map.spawns, [profile]: ids } : Object.fromEntries(Object.entries(map.spawns).filter(([k]) => k !== profile)) }); }} placeholder="p0,p12,p24,p36" /></label></div><p className="subtle">连接路线：先选择起点，再点“连接路线”，最后点终点。保存时检查所有出口和出生点的连通性。</p></div>{inspection && <ContentDetails item={inspection} close={() => setInspection(undefined)} />}</section>;
}

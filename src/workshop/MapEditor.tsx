import { Fragment, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Hand, Link2, MousePointer2, Plus, SquareDashed } from 'lucide-react';
import { ContentDetails, inspectPanel, type Inspection } from '../components/ContentDetails';
import { mapTopologyIssues, panelTypes, spawnProblemMessages, spawnProblems } from '../shared/content';
import { MAX_MAP_PANELS, MAX_PANEL_EXITS, MIN_MAP_PANELS, clearSpawnProfile, panelIdProblem, removePanels, renamePanelId, setSpawnSeat, spawnSeats } from '../shared/mapEditing';
import { PANEL_LABELS, SEAT_COLORS } from '../shared/labels';
import { MAP_COORDINATE_LIMITS, mapBoardLayout, withinMapBounds } from '../shared/mapLayout';
import { samplePack, starterMap } from '../shared/sample';
import { t, tp } from '../shared/text';
import type { MapBackground, MapDefinition, MapPlacementBounds, PanelType } from '../shared/types';
// DEV-173（真人 2026-12-09）：背景图片一节——配置写进地图的 `background`（进撤销／重做栈），
// 预览走画布里那层与对局棋盘同一份的 MapBackgroundLayer；状态行读同一只加载 hook。
import { useBackgroundImage } from '../components/MapBackground';
import { BACKGROUND_SCALE_MAX, BACKGROUND_SCALE_MIN, BACKGROUND_TINT_DEFAULT_OPACITY, isValidBackgroundUrl, normalizeBackground } from '../shared/mapBackground';
import { MapCanvas, canPlace, snapPoint, type MapTool, type Point, type Route } from './MapCanvas';
import './mapWorkspace.css';

interface Props {
  map: MapDefinition;
  onChange: (patch: Partial<MapDefinition>) => void;
  settings: ReactNode;
  profile: string;
  onProfile: (profile: string) => void;
}
type HistoryEntry = {
  before: Partial<MapDefinition>; after: Partial<MapDefinition>;
  beforeSelection: ReadonlySet<string>; afterSelection: ReadonlySet<string>;
};
const tools = {
  select: 'workshop.jsx.182', place: 'workshop.jsx.184', route: 'workshop.jsx.183',
  spawn: 'workshop.map.spawn_pick', check: 'workshop.map.check', settings: 'workshop.map.settings',
} as const;
const profiles = ['4', '5', '6', '7', '8'];
const boundsFields = {
  left: 'workshop.map.bounds_left', top: 'workshop.map.bounds_top',
  right: 'workshop.map.bounds_right', bottom: 'workshop.map.bounds_bottom',
} as const;
const boundsKeys = Object.keys(boundsFields) as (keyof MapPlacementBounds)[];
const idProblems = {
  empty: 'workshop.map.id_empty', invalid: 'workshop.map.id_invalid',
  reserved: 'workshop.map.id_reserved', duplicate: 'workshop.map.id_duplicate',
} as const;
const panelLabel = (panel: MapDefinition['panels'][number]) => panel.label ? panel.id + ' · ' + panel.label : panel.id + ' · ' + PANEL_LABELS[panel.type];

export function MapEditor({ map, onChange, settings, profile, onProfile }: Props) {
  const [tool, setTool] = useState<MapTool>('select');
  const [pan, setPan] = useState(true);
  const [snap, setSnap] = useState(true);
  const [brush, setBrush] = useState<PanelType>('neutral');
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  const [chain, setChain] = useState(false);
  const [source, setSource] = useState<string>();
  const [route, setRoute] = useState<Route>();
  const [seat, setSeat] = useState(0);
  const [template, setTemplate] = useState('small');
  const [pickingTitle, setPickingTitle] = useState(false);
  const [undo, setUndo] = useState<HistoryEntry[]>([]);
  const [redo, setRedo] = useState<HistoryEntry[]>([]);
  const [notice, setNotice] = useState('');
  const [rename, setRename] = useState<{ id: string; text: string }>();
  const [deleting, setDeleting] = useState(false);
  const [focus, setFocus] = useState<{ point?: Point; epoch: number }>({ epoch: 0 });
  const [resetEpoch, setResetEpoch] = useState(0);
  const [inspection, setInspection] = useState<Inspection>();
  const chosen = map.panels.filter(panel => selected.has(panel.id));
  const panel = chosen.length === 1 ? chosen[0] : undefined;
  const routes = map.panels.flatMap(item => item.exits.filter(to => selected.has(item.id) || selected.has(to)).map(to => ({ from: item.id, to })));
  const seatLoss = Object.entries(map.spawns).flatMap(([count, seats]) =>
    seats.flatMap((id, index) => selected.has(id) ? [t('workshop.map.seat_loss', { count, n: tp(index + 1) })] : []));
  const seats = spawnSeats(map, profile);
  const bounds = map.placementBounds ?? MAP_COORDINATE_LIMITS;
  // DEV-173：背景图片的棋盘矩形与对局棋盘同一份（mapBoardLayout 的结果），传给画布那层预览。
  const boardLayout = mapBoardLayout(map);
  const titlePosition = boardLayout.title;
  const enabled = Object.hasOwn(map.spawns, profile);
  // DEV-173：背景图片一节的草稿。链接在输入框里逐键改（还没生效），Enter / blur 才落进地图；
  // 缩放／平铺／位置是离散控件，改一下就落（当场预览、进撤销栈）。外部改动（撤销／重做）把
  // 链接输入框同步回地图里那一条——与「当前格子」那套改名草稿同一口径。
  const [backgroundUrl, setBackgroundUrl] = useState(map.background?.url ?? '');
  useEffect(() => { setBackgroundUrl(map.background?.url ?? ''); }, [map.background?.url]);
  const backgroundEntry = useBackgroundImage(map.background?.url);
  // FB-097（玩家 2026-11-23：「制作地图过程中无法保存并弹出 definitions.0.spawns.5.0: Invalid」）：
  // 那一档人数的出生点没配齐本来就拦（缺了那一档，那个人数开不了局），拦得对，问题是玩家当时只看得到一串字段路径。
  // 现在在出生点这一栏当场说清楚：这一档差哪几席、以及**别的档**也还差着（玩家盯着自己正在编辑的那一档，
  // 根本不知道另一档的空洞会让整个作品存不下去——那正是那位玩家撞到的情形）。
  const spawnIssues = spawnProblems(map);
  const currentSpawnIssue = spawnIssues.find(problem => problem.profile === profile);
  const otherSpawnProfiles = [...new Set(spawnIssues.filter(problem => problem.profile !== profile).map(problem => problem.profile))];
  const idDraft = panel && rename?.id === panel.id ? rename.text : undefined;
  const idProblem = panel && idDraft !== undefined
    ? panelIdProblem(idDraft, map.panels.filter(item => item.id !== panel.id).map(item => item.id)) : null;
  const routeSource = map.panels.find(item => item.id === source);
  const routeTarget = route && map.panels.find(item => item.id === route.to);
  const selectedRoute = route && routeTarget && map.panels.some(item => item.id === route.from && item.exits.includes(route.to)) ? route : undefined;

  function commit(patch: Partial<MapDefinition>, nextSelection = selected) {
    if (map.locked) return;
    const keys = (Object.keys(patch) as (keyof MapDefinition)[]).filter(key => !Object.is(patch[key], map[key]));
    if (!keys.length) return;
    const before = Object.fromEntries(keys.map(key => [key, map[key]]));
    const after = Object.fromEntries(keys.map(key => [key, patch[key]]));
    setUndo(previous => [...previous.slice(-99), { before, after, beforeSelection: selected, afterSelection: nextSelection }]);
    setRedo([]);
    setSelected(nextSelection);
    setDeleting(false);
    onChange(after);
  }

  // DEV-173：背景图片的两个落盘口。链接（Enter / blur 才生效；清空＝整条背景撤掉）与
  // 其余控件（改一下就落）。两支都过 normalizeBackground 收口，与保存校验同一把尺；
  // 与当前值完全一样就不落，免得撤销栈里塞一条空记录。
  function commitBackground(next: MapBackground | undefined) {
    if (map.locked) return;
    if (next && map.background && JSON.stringify(map.background) === JSON.stringify(next)) return;
    commit({ background: next });
  }
  function commitBackgroundUrl() {
    const url = backgroundUrl.trim();
    if (!url) { commitBackground(undefined); return; }
    if (!isValidBackgroundUrl(url)) { setNotice(t('validate.background_url_invalid')); return; }
    const base = map.background ?? { url: '', scale: 1, tile: false, offsetX: 0, offsetY: 0 };
    commitBackground(normalizeBackground({ ...base, url }));
  }
  function patchBackground(patch: Partial<MapBackground>) {
    if (!map.background) return;
    commitBackground(normalizeBackground({ ...map.background, ...patch }));
  }

  function history(forward: boolean) {
    if (map.locked) return;
    const entry = (forward ? redo : undo).at(-1);
    if (!entry) return;
    const expected = forward ? entry.before : entry.after;
    if (Object.entries(expected).some(([key, value]) => {
      const current = map[key as keyof MapDefinition];
      return current !== value && JSON.stringify(current) !== JSON.stringify(value);
    })) {
      setUndo([]);
      setRedo([]);
      setNotice(t('workshop.map.history_conflict'));
      return;
    }
    if (forward) {
      setRedo(redo.slice(0, -1));
      setUndo([...undo, entry]);
    } else {
      setUndo(undo.slice(0, -1));
      setRedo([...redo, entry]);
    }
    setSelected(forward ? entry.afterSelection : entry.beforeSelection);
    setSource(undefined);
    setRoute(undefined);
    setRename(undefined);
    setDeleting(false);
    setPickingTitle(false);
    setNotice('');
    onChange(forward ? entry.after : entry.before);
  }

  function changeTool(next: MapTool) {
    setTool(next);
    setSource(undefined);
    setRoute(undefined);
    setNotice('');
    setDeleting(false);
    setPickingTitle(false);
  }

  function locate(id: string, next: MapTool = 'select') {
    changeTool(next);
    const item = map.panels.find(candidate => candidate.id === id);
    if (!item) return;
    setFocus(previous => ({ point: { x: item.x, y: item.y }, epoch: previous.epoch + 1 }));
    if (next === 'route') setSource(id);
    else setSelected(new Set([id]));
  }

  function addRoute(from: string, to: string, advance = false) {
    if (map.locked) return;
    const start = map.panels.find(item => item.id === from);
    if (!start || from === to) return;
    if (start.exits.includes(to)) {
      if (advance) setSource(to);
      setNotice(t('workshop.map.route_exists'));
      return;
    }
    if (start.exits.length >= MAX_PANEL_EXITS) {
      setNotice(t('workshop.map.route_limit', { id: from, count: tp(MAX_PANEL_EXITS) }));
      return;
    }
    if (advance) setSource(to);
    commit({ panels: map.panels.map(item => item === start ? { ...item, exits: [...item.exits, to] } : item) });
  }

  function assign(index: number, id: string) {
    if (map.locked || seats[index] === id) return;
    const owner = seats.indexOf(id);
    if (id && owner >= 0 && !window.confirm(t('workshop.map.swap_seats', { id, n: tp(owner + 1) }))) return;
    const next = setSpawnSeat(map, profile, index, id);
    commit({ spawns: next.spawns });
  }

  function click(point: Point, id?: string, hit?: Route, additive = false) {
    setNotice('');
    setDeleting(false);
    if (tool === 'settings' && pickingTitle && !map.locked) {
      const position = snapPoint(point, snap);
      if (!withinMapBounds(position, MAP_COORDINATE_LIMITS)) {
        setNotice(t('workshop.map.title_outside'));
        return;
      }
      commit({ titlePosition: position });
      setPickingTitle(false);
      return;
    }
    if (tool === 'place' && !id && !map.locked) {
      const position = snapPoint(point, snap);
      if (map.panels.length >= MAX_MAP_PANELS || !canPlace(map.panels, position, bounds)) {
        setNotice(t(map.panels.length >= MAX_MAP_PANELS ? 'workshop.map.tile_limit' : 'workshop.map.invalid_placement'));
        return;
      }
      let next = 1;
      const ids = new Set(map.panels.map(item => item.id));
      while (ids.has('tile-' + next)) next++;
      commit({ panels: [...map.panels, { id: 'tile-' + next, ...position, type: brush, exits: [] }] }, new Set(['tile-' + next]));
    }
    if (tool === 'route') {
      if (id && routeSource && id !== routeSource.id) addRoute(routeSource.id, id, chain);
      else { setSource(id && id !== source ? id : undefined); setRoute(hit); }
    }
    if (tool === 'spawn' && id) assign(seat, id);
    if (tool === 'select') {
      setRename(undefined);
      const next = additive ? new Set(selected) : new Set<string>();
      if (id && additive && next.has(id)) next.delete(id);
      else if (id) next.add(id);
      setSelected(next);
    }
  }

  function removeSelection() {
    const result = removePanels(map, [...selected], { reconnect: false, minimum: 0 });
    if (!result.removed) return;
    commit({ panels: result.map.panels, spawns: result.map.spawns }, new Set());
    setNotice(t('workshop.map.removed', { n: tp(result.removed) }));
  }

  function renamePanel() {
    if (!panel || idDraft === undefined) return;
    if (idProblem) { setNotice(t(idProblems[idProblem])); return; }
    setRename(undefined);
    const result = renamePanelId(map, panel.id, idDraft);
    if (!result.changed) return;
    commit({ panels: result.map.panels, spawns: result.map.spawns, effectGraph: result.map.effectGraph, scripts: result.map.scripts }, new Set([idDraft.trim()]));
    setNotice(t('workshop.map.renamed', { id: idDraft.trim(), n: tp(result.changed) }));
  }

  function applyTemplate() {
    if (map.locked) return;
    const layout = template === 'large' ? samplePack().definitions.find(item => item.kind === 'map')! : starterMap();
    if (template !== 'empty' && layout.panels.some(item => !withinMapBounds(item, bounds))) {
      setNotice(t('workshop.map.template_outside'));
      return;
    }
    if (!window.confirm(t('workshop.map.apply_template_confirm'))) return;
    commit(template === 'empty' ? { panels: [], spawns: {} } : { panels: layout.panels, spawns: layout.spawns }, new Set());
    setSource(undefined);
    setRoute(undefined);
    setResetEpoch(value => value + 1);
  }

  function applyBounds(next: MapPlacementBounds) {
    if (next.left >= next.right || next.top >= next.bottom) {
      setNotice(t('workshop.map.bounds_order'));
      return;
    }
    const outside = map.panels.find(item => !withinMapBounds(item, next));
    if (outside) {
      setNotice(t('workshop.map.bounds_excludes', { id: outside.id }));
      setFocus(previous => ({ point: { x: outside.x, y: outside.y }, epoch: previous.epoch + 1 }));
      return;
    }
    if (boundsKeys.every(key => bounds[key] === next[key])) return;
    commit({ placementBounds: next });
    setNotice(t('workshop.map.bounds_applied'));
  }

  // FB-097 追加（dev 2026-11-23 18:24）：这一列现在每条带两句可选的 `fix`（怎么修），
  // 前两类（格子太少、路线数不对）本来就没有第二种修法，所以标成可选并在这里把类型写全。
  // FB-097 追加（dev 2026-11-23 23:34：「虽然分开了，但是相同的操作提示显示了复数次。需要合并相同的提示」）：
  // 「检查地图」这一页按**人数档**各列一句错误，可它们的修法往往是同一句话（删一张格子＝每一档都差那一席，
  // 五档就是五句一样的「去哪儿补」）。修法按文案合并：同一个句子只写在第一条下面，后面几条只留错误那句。
  const shownFixes = new Set<string>();
  const fixOnce = (fix?: string) => (fix && !shownFixes.has(fix) ? (shownFixes.add(fix), fix) : undefined);
  const problems: { message: string; fix?: string; action?: () => void }[] = tool === 'check' ? [
    ...(map.panels.length < MIN_MAP_PANELS ? [{ message: t('workshop.map.remove_floor', { min: tp(MIN_MAP_PANELS) }), action: () => changeTool('place') }] : []),
    ...map.panels.filter(item => !item.exits.length || item.exits.length > MAX_PANEL_EXITS).map(item => ({
      message: item.exits.length ? t('workshop.map.route_limit', { id: item.id, count: tp(MAX_PANEL_EXITS) }) : t('workshop.map.no_exits', { id: item.id }),
      action: () => locate(item.id, 'route'),
    })),
    ...[...mapTopologyIssues(map)].map(issue => ({
      message: issue.message,
      // FB-097 追加（dev 2026-11-23 18:24）：错误下面另起一行写怎么修，这一行不带跳转（要点的是上面那句）。
      fix: fixOnce(issue.fix),
      action: issue.panelId ? () => locate(issue.panelId!, 'route') : issue.profile ? () => {
        changeTool('spawn');
        onProfile(profiles.includes(issue.profile!) ? issue.profile! : '4');
        setSeat(issue.seat ?? 0);
      } : undefined,
    })),
  ] : [];

  return <section className="panel map-editor map-workspace" onKeyDown={event => {
    if ((event.target as Element).closest('input,select,textarea,[contenteditable]')) return;
    const key = event.key.toLowerCase();
    if ((event.ctrlKey || event.metaKey) && ['y', 'z'].includes(key)) {
      event.preventDefault();
      history(key === 'y' || event.shiftKey);
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (key === 'escape') {
      if (pickingTitle) setPickingTitle(false);
      else if (deleting) setDeleting(false);
      else if (source || route) { setSource(undefined); setRoute(undefined); }
      else if (tool !== 'select') changeTool('select');
      else setSelected(new Set());
    }
    if (key === 'delete' && !map.locked && tool === 'select' && chosen.length) { event.preventDefault(); setDeleting(true); }
    if (event.repeat) return;
    if (key === 'v') changeTool('select');
    if (key === 'p' && !map.locked) changeTool('place');
    if (key === 'l') changeTool('route');
    if (key === 's') changeTool('spawn');
  }}>
    <div className="map-tools">
      {Object.entries(tools).map(([key, label]) => <button key={key} className="button secondary" aria-pressed={tool === key}
        disabled={key === 'place' && !!map.locked} onClick={() => changeTool(key as MapTool)}>
        {key === 'select' && <MousePointer2 size={15} />}{key === 'place' && <Plus size={15} />}{key === 'route' && <Link2 size={15} />}{t(label)}
      </button>)}
      <button className="button secondary" disabled={!undo.length || !!map.locked} onClick={() => history(false)}>{t('workshop.map.undo')}</button>
      <button className="button secondary" disabled={!redo.length || !!map.locked} onClick={() => history(true)}>{t('workshop.map.redo')}</button>
    </div>
    <div className="map-workspace-body">
      <div className="map-workspace-main">
        <div className="map-tools map-view-tools">
          <button className="button secondary" aria-pressed={pan} onClick={() => setPan(true)}><Hand size={15} />{t('workshop.map.drag_pan')}</button>
          <button className="button secondary" aria-pressed={!pan} onClick={() => { changeTool('select'); setPan(false); }}><SquareDashed size={15} />{t('workshop.map.drag_marquee')}</button>
          <label className="checkbox-label"><input type="checkbox" checked={snap} onChange={event => setSnap(event.target.checked)} />{t('workshop.map.snap')}</label>
        </div>
        <MapCanvas panels={map.panels} bounds={bounds} title={{ name: map.name, position: titlePosition, picking: pickingTitle }}
          events={map.events}
          background={map.background} backgroundLayout={boardLayout}
          tool={tool} pan={pan} snap={snap} brush={brush} selected={selected} readOnly={!!map.locked}
          source={routeSource?.id} route={selectedRoute} seats={tool === 'spawn' ? seats : undefined}
          focus={focus.point} focusEpoch={focus.epoch} resetEpoch={resetEpoch} onClick={click}
          onBox={(ids, additive) => { setDeleting(false); setSelected(new Set(additive ? [...selected, ...ids] : ids)); }}
          onMove={(ids, delta) => commit({ panels: map.panels.map(item => ids.has(item.id) ? { ...item, x: item.x + delta.x, y: item.y + delta.y } : item) }, ids)}
          onBackgroundChange={next => commitBackground(next)}
          onInspect={id => { const item = map.panels.find(entry => entry.id === id); if (item) setInspection(inspectPanel(map, item, item.type)); }} />
        <div className="map-workspace-status">
          <span className="subtle">{t('workshop.map.board_status', { n: tp(map.panels.length), links: tp(map.panels.reduce((sum, item) => sum + item.exits.length, 0)) })}</span>
          {notice && <span className="map-edit-notice" role="status">{notice}</span>}
        </div>
      </div>
      <aside className="map-workspace-inspector" aria-label={t('workshop.map.inspector')}>
        {tool === 'settings' && <>
          <section className="map-layout-settings">
            <h3>{t('workshop.map.layout')}</h3>
            <div className="map-inspector-actions">
              <button className="button secondary" aria-pressed={pickingTitle} disabled={!!map.locked}
                onClick={() => { setPickingTitle(!pickingTitle); setNotice(''); }}>{t('workshop.map.title_pick')}</button>
              <button className="button secondary" disabled={!map.titlePosition || !!map.locked} onClick={() => {
                commit({ titlePosition: undefined }); setPickingTitle(false); setNotice('');
              }}>{t('workshop.map.title_reset')}</button>
            </div>
            <p className="subtle">{pickingTitle ? t('workshop.map.title_pick_hint') : map.titlePosition
              ? t('workshop.map.title_coordinates', { x: tp(titlePosition.x), y: tp(titlePosition.y) })
              : t('workshop.map.title_auto')}</p>
            <form key={boundsKeys.map(key => bounds[key]).join(',')} onSubmit={event => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              const next = Object.fromEntries(boundsKeys.map(key => [key, Number(data.get(key))])) as unknown as MapPlacementBounds;
              applyBounds(next);
            }}>
              <h3>{t('workshop.map.bounds')}</h3>
              <p className="subtle">{t('workshop.map.bounds_hint')}</p>
              <div className="map-bounds-fields">
                {boundsKeys.map(key => <label key={key}>{t(boundsFields[key])}
                  <input name={key} type="number" step="any" min={0}
                    max={key === 'left' || key === 'right' ? MAP_COORDINATE_LIMITS.right : MAP_COORDINATE_LIMITS.bottom}
                    required defaultValue={bounds[key]} disabled={!!map.locked} />
                </label>)}
              </div>
              <div className="map-inspector-actions">
                <button type="submit" className="button secondary" disabled={!!map.locked}>{t('workshop.map.bounds_apply')}</button>
                <button type={map.placementBounds ? 'button' : 'reset'} className="button secondary" disabled={!!map.locked} onClick={() => {
                  if (map.placementBounds) commit({ placementBounds: undefined });
                  setNotice('');
                }}>{t('workshop.map.bounds_reset')}</button>
              </div>
            </form>
          </section>
          {/* DEV-173（真人 2026-12-09）：背景图片。作品文件只存链接与摆放参数（图片不进文件），
              对局时按这条链接加载；这里改的每一项都当场在画布上预览——画布那层与对局棋盘是同一个
              组件、同一份几何，所以预览到的就是局内会看到的。链接 Enter / blur 才落盘，
              其余控件改一下就落（都进撤销／重做栈）。
              DEV-174（真人同日第二轮：「纯文本控制位置大小太难操作……例如说颜色蒙版」）：位置与大小
              多一条画布上的直接操作（虚线框拖＝移动、四角手柄拖＝等比缩放，见 MapCanvas）；另加
              简单调整——整体透明度是整层滑条，颜色蒙版勾上才出颜色与强度两项（DEV-175 去掉亮度）。
              全部与画布拖拽同一份字段、同走 commit（撤销栈）。 */}
          <section className="map-layout-settings">
            <h3>{t('workshop.map.background')}</h3>
            <p className="subtle">{t('workshop.map.background_hint')}</p>
            <p className="subtle">{t('workshop.map.background_drag_hint')}</p>
            <label>{t('workshop.map.background_url')}
              <input type="text" inputMode="url" placeholder="https://…" value={backgroundUrl}
                disabled={!!map.locked}
                onChange={event => setBackgroundUrl(event.target.value)}
                onBlur={commitBackgroundUrl}
                onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); commitBackgroundUrl(); } }} />
            </label>
            <label className="checkbox-label"><input type="checkbox" checked={!!map.background?.tile}
              disabled={!!map.locked || !map.background}
              onChange={event => patchBackground({ tile: event.target.checked })} />{t('workshop.map.background_tile')}</label>
            <label>{t('workshop.map.background_scale')}
              <input type="number" min={Math.round(BACKGROUND_SCALE_MIN * 100)} max={Math.round(BACKGROUND_SCALE_MAX * 100)} step={1}
                disabled={!!map.locked || !map.background}
                value={Math.round((map.background?.scale ?? 1) * 100)}
                onChange={event => patchBackground({ scale: Math.min(BACKGROUND_SCALE_MAX, Math.max(BACKGROUND_SCALE_MIN, Number(event.target.value) / 100)) })} />
            </label>
            <div className="map-bounds-fields">
              <label>{t('workshop.map.background_offset_x')}
                <input type="number" step="any" disabled={!!map.locked || !map.background}
                  value={map.background?.offsetX ?? 0}
                  onChange={event => patchBackground({ offsetX: Number(event.target.value) })} />
              </label>
              <label>{t('workshop.map.background_offset_y')}
                <input type="number" step="any" disabled={!!map.locked || !map.background}
                  value={map.background?.offsetY ?? 0}
                  onChange={event => patchBackground({ offsetY: Number(event.target.value) })} />
              </label>
            </div>
            {/* DEV-174：两项简单调整。整体透明度是整层滑条；颜色蒙版勾上才出颜色与强度两项
                （缺省强度 0.5）。与画布拖拽同一份字段、同走 commit（撤销栈）。
                DEV-175：同一波加过的「亮度」滑条移除——真人复验「没有反应……必要性不大」。 */}
            <label>{t('workshop.map.background_opacity')}
              <input type="range" min={0} max={100} step={1} disabled={!!map.locked || !map.background}
                value={Math.round((map.background?.opacity ?? 1) * 100)}
                onChange={event => patchBackground({ opacity: Number(event.target.value) / 100 })} />
            </label>
            <label className="checkbox-label"><input type="checkbox" checked={!!map.background?.tint}
              disabled={!!map.locked || !map.background}
              onChange={event => patchBackground({ tint: event.target.checked ? { color: '#dc8555', opacity: BACKGROUND_TINT_DEFAULT_OPACITY } : undefined })} />{t('workshop.map.background_tint')}</label>
            {map.background?.tint && <>
              <label>{t('workshop.map.background_tint_color')}
                <input type="color" disabled={!!map.locked} value={map.background.tint.color}
                  onChange={event => { const tint = map.background?.tint; if (tint) patchBackground({ tint: { ...tint, color: event.target.value } }); }} />
              </label>
              <label>{t('workshop.map.background_tint_strength')}
                <input type="range" min={0} max={100} step={1} disabled={!!map.locked}
                  value={Math.round(map.background.tint.opacity * 100)}
                  onChange={event => { const tint = map.background?.tint; if (tint) patchBackground({ tint: { ...tint, opacity: Number(event.target.value) / 100 } }); }} />
              </label>
            </>}
            <p className="subtle" role="status">{!map.background ? t('workshop.map.background_none')
              : backgroundEntry?.status === 'ready' ? t('workshop.map.background_size', { w: tp(backgroundEntry.width), h: tp(backgroundEntry.height) })
              : backgroundEntry?.status === 'error' ? t('workshop.map.background_error')
              : t('workshop.map.background_loading')}</p>
            <div className="map-inspector-actions">
              <button className="button secondary" disabled={!map.background || !!map.locked}
                onClick={() => commitBackground(undefined)}>{t('workshop.map.background_reset')}</button>
            </div>
          </section>
          {settings}
        </>}
        {tool === 'select' && <>
          <h3>{t('workshop.map.tiles')}</h3>
          <label>{t('workshop.map.locate')}<select value={panel?.id ?? ''} onChange={event => { if (event.target.value) locate(event.target.value); }}>
            <option value="">{t('workshop.map.locate')}</option>
            {map.panels.map(item => <option key={item.id} value={item.id}>{panelLabel(item)}</option>)}
          </select></label>
          {!chosen.length && <p className="subtle">{t('workshop.map.selection_hint')}</p>}
          {chosen.length > 0 && <fieldset disabled={!!map.locked}>
            {chosen.length > 1 && <p className="map-picked-count">{t('workshop.map.picked_count', { n: tp(chosen.length) })}</p>}
            {panel && <label>{t('workshop.jsx.185')}<input maxLength={80} aria-invalid={!!idProblem} value={idDraft ?? panel.id}
              onChange={event => setRename({ id: panel.id, text: event.target.value })} onBlur={renamePanel}
              onKeyDown={event => {
                if (event.key === 'Enter') { event.preventDefault(); renamePanel(); }
                if (event.key === 'Escape') setRename(undefined);
              }} /></label>}
            <label>{t('workshop.jsx.186')}<select value={chosen.every(item => item.type === chosen[0].type) ? chosen[0].type : ''}
              onChange={event => { const type = event.target.value as PanelType; if (type) commit({ panels: map.panels.map(item => selected.has(item.id) ? { ...item, type } : item) }); }}>
              <option value="" disabled>{t('workshop.map.mixed_type')}</option>
              {panelTypes.map(type => <option key={type} value={type}>{PANEL_LABELS[type]}</option>)}
            </select></label>
            {panel?.type === 'warpNode' && <label>{t('workshop.jsx.187')}<select value={panel.warpGroup ?? 0}
              onChange={event => commit({ panels: map.panels.map(item => item === panel ? { ...item, warpGroup: Number(event.target.value) } : item) })}>
              {[0, 1, 2, 3].map(n => <option key={n} value={n}>{t('workshop.jsxp.26', { p0: tp(n + 1) })}</option>)}
            </select></label>}
            <label className="checkbox-label"><input type="checkbox" checked={chosen.every(item => item.multiplier === 2)}
              onChange={event => commit({ panels: map.panels.map(item => selected.has(item.id) ? { ...item, multiplier: event.target.checked ? 2 : 1 } : item) })} />{t('workshop.jsx.188')}</label>
            {panel && <div className="exits-list"><strong>{t('workshop.jsx.189')}</strong>{panel.exits.map((to, index) =>
              <button className="text-button" key={index} onClick={() => { changeTool('route'); setRoute({ from: panel.id, to }); }}>{panel.id} → {to}</button>)}</div>}
            {chosen.length > 1 && <button className="button secondary" disabled={!routes.length} onClick={() => {
              commit({ panels: map.panels.map(item => ({ ...item, exits: selected.has(item.id) ? [] : item.exits.filter(to => !selected.has(to)) })) });
              setNotice(t('workshop.map.routes_cleared', { n: tp(routes.length) }));
            }}>{t('workshop.map.clear_routes', { n: tp(routes.length) })}</button>}
            <button className="button danger" onClick={() => setDeleting(true)}>{t('workshop.map.remove_selected', { n: tp(chosen.length) })}</button>
            {deleting && <div className="map-delete-preview">
              <strong>{t('workshop.map.delete_preview', { n: tp(chosen.length) })}</strong>
              <p>{t('workshop.map.delete_links', { n: tp(routes.length) })} {routes.map(edge => edge.from + ' → ' + edge.to).join('、')}</p>
              <p>{t('workshop.map.delete_seats', { n: tp(seatLoss.length) })} {seatLoss.join('、')}</p>
              <button className="button danger" onClick={removeSelection}>{t('workshop.map.confirm_delete')}</button>
              <button className="button secondary" onClick={() => setDeleting(false)}>{t('workshop.map.cancel')}</button>
            </div>}
          </fieldset>}
        </>}
        {tool === 'place' && <>
          <h3>{t('workshop.jsx.184')}</h3>
          <label>{t('workshop.jsx.186')}<select value={brush} onChange={event => setBrush(event.target.value as PanelType)}>
            {panelTypes.map(type => <option key={type} value={type}>{PANEL_LABELS[type]}</option>)}
          </select></label>
          <p className="subtle">{t('workshop.map.place_hint')}</p>
          <label>{t('workshop.map.template')}<select value={template} onChange={event => setTemplate(event.target.value)}>
            <option value="small">{t('workshop.map.template_small')}</option><option value="large">{t('workshop.map.template_large')}</option><option value="empty">{t('workshop.map.template_empty')}</option>
          </select></label>
          <button className="button secondary" onClick={applyTemplate}>{t('workshop.map.apply_template')}</button>
        </>}
        {tool === 'route' && <>
          <h3>{t('workshop.jsx.183')}</h3>
          <div className="map-inspector-actions">
            <button className="button secondary" aria-pressed={!chain} onClick={() => setChain(false)}>{t('workshop.map.route_fixed')}</button>
            <button className="button secondary" aria-pressed={chain} onClick={() => setChain(true)}>{t('workshop.map.route_chain')}</button>
          </div>
          <p className="subtle">{t(chain ? 'workshop.map.route_chain_hint' : 'workshop.map.route_fixed_hint')}</p>
          {selectedRoute ? <>
            <p>{selectedRoute.from} → {selectedRoute.to}</p>
            <div className="map-inspector-actions">
              <button className="button danger" disabled={!!map.locked} onClick={() => {
                commit({ panels: map.panels.map(item => item.id === selectedRoute.from ? { ...item, exits: item.exits.filter(to => to !== selectedRoute.to) } : item) });
                setRoute(undefined);
              }}>{t('workshop.map.remove_route')}</button>
              <button className="button secondary" disabled={!!map.locked || routeTarget!.exits.includes(selectedRoute.from)}
                onClick={() => addRoute(selectedRoute.to, selectedRoute.from)}>{t('workshop.map.reverse_route')}</button>
            </div>
          </> : <>
            <label>{t('workshop.map.route_source')}<select value={source ?? ''} onChange={event => setSource(event.target.value || undefined)}>
              <option value="">—</option>{map.panels.map(item => <option key={item.id} value={item.id}>{panelLabel(item)}</option>)}
            </select></label>
            {routeSource && <>
              <label>{t('workshop.map.route_target')}<select disabled={!!map.locked} value="" onChange={event => { if (event.target.value) addRoute(routeSource.id, event.target.value, chain); }}>
                <option value="">—</option>{map.panels.filter(item => item !== routeSource).map(item => <option key={item.id} value={item.id}>{panelLabel(item)}</option>)}
              </select></label>
              <div className="exits-list"><strong>{t('workshop.jsx.189')}</strong>{routeSource.exits.map((to, index) =>
                <button className="text-button" key={index} onClick={() => setRoute({ from: routeSource.id, to })}>{routeSource.id} → {to}</button>)}</div>
            </>}
          </>}
        </>}
        {tool === 'spawn' && <>
          <h3>{t('workshop.map.spawns')}</h3>
          <label>{t('workshop.jsx.191')}<select value={profile} onChange={event => { onProfile(event.target.value); setSeat(0); }}>
            {profiles.map(count => <option key={count} value={count}>{t('workshop.jsxp.27', { p0: count })} · {map.spawns[count]?.filter(Boolean).length ?? 0}/{count}</option>)}
          </select></label>
          <p className="subtle">{t('workshop.map.seat_hint', { n: tp(seat + 1) })}</p>
          {/* FB-097：这一档坏在哪几席，直接把保存时那句人话摆在眼前（同一份 `spawnProblemMessages`，两处不会说两套话）。
              dev 2026-11-23 18:24 追加：错误与修法分两条——上面那条赭色写「差哪一席」，下面那条另起一条写「去哪儿补」，
              挤成一条的时候它在窄栏里换三四行，作者读完开头就找不到后半句了。*/}
          {currentSpawnIssue && spawnProblemMessages(map, currentSpawnIssue).map(issue => <div key={issue.seat}>
            <p className="map-edit-notice warn" role="alert">{issue.message}</p>
            {issue.fix && <p className="map-edit-notice hint" role="status">{issue.fix}</p>}
          </div>)}
          {otherSpawnProfiles.length > 0 && <p className="map-edit-notice warn" role="status">{t('workshop.map.spawn_other_profiles', { list: otherSpawnProfiles.join(t('validate.list_separator')) })}</p>}
          <div className="map-spawn-rows">{seats.map((id, index) => <div key={index} className="map-spawn-row">
            <button className="button secondary" aria-pressed={seat === index} onClick={() => setSeat(index)}>
              <span className="seat-avatar" style={{ background: SEAT_COLORS[index] }}>{index + 1}</span>{t('workshop.map.spawn_row', { n: tp(index + 1) })}
            </button>
            <select aria-label={t('workshop.map.spawn_row', { n: tp(index + 1) })} disabled={!!map.locked} value={id}
              onChange={event => assign(index, event.target.value)}>
              <option value="">{t('workshop.map.spawn_none')}</option>{map.panels.map(item => <option key={item.id} value={item.id}>{panelLabel(item)}</option>)}
            </select>
          </div>)}</div>
          <button className="button secondary" disabled={!enabled || !!map.locked} onClick={() => commit({ spawns: clearSpawnProfile(map, profile).spawns })}>{t('workshop.map.disable_profile')}</button>
        </>}
        {tool === 'check' && <>
          <h3>{t('workshop.map.check')}</h3>
          {!problems.length && <p>{t('workshop.map.check_passed')}</p>}
          {/* FB-097 追加（dev 2026-11-23 18:24）：上面那颗按钮是「错在哪＋点它跳过去」，下面另起一行写怎么修。
              原来这两件挤在按钮那一行里，一行换三四行，跳过去要办的第一件事反倒被埋在了后半句。*/}
          {problems.map((issue, index) => <Fragment key={index}>
            {issue.action
              ? <button className="button secondary map-issue" onClick={issue.action}>{issue.message}</button>
              : <p>{issue.message}</p>}
            {issue.fix && <p className="map-issue-fix">{issue.fix}</p>}
          </Fragment>)}
        </>}
      </aside>
    </div>
    {inspection && <ContentDetails item={inspection} close={() => setInspection(undefined)} />}
  </section>;
}

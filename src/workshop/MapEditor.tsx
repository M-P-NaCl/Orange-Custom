import { useState } from 'react';
import type { ReactNode } from 'react';
import { Hand, Link2, MousePointer2, Plus, SquareDashed } from 'lucide-react';
import { ContentDetails, inspectPanel, type Inspection } from '../components/ContentDetails';
import { mapTopologyIssues, panelTypes } from '../shared/content';
import { MAX_MAP_PANELS, MAX_PANEL_EXITS, MIN_MAP_PANELS, clearSpawnProfile, panelIdProblem, removePanels, renamePanelId, setSpawnSeat, spawnSeats } from '../shared/mapEditing';
import { PANEL_LABELS, SEAT_COLORS } from '../shared/labels';
import { MAP_COORDINATE_LIMITS, mapBoardLayout, withinMapBounds } from '../shared/mapLayout';
import { samplePack, starterMap } from '../shared/sample';
import { t, tp } from '../shared/text';
import type { MapDefinition, MapPlacementBounds, PanelType } from '../shared/types';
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
  const titlePosition = mapBoardLayout(map).title;
  const enabled = Object.hasOwn(map.spawns, profile);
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

  const problems = tool === 'check' ? [
    ...(map.panels.length < MIN_MAP_PANELS ? [{ message: t('workshop.map.remove_floor', { min: tp(MIN_MAP_PANELS) }), action: () => changeTool('place') }] : []),
    ...map.panels.filter(item => !item.exits.length || item.exits.length > MAX_PANEL_EXITS).map(item => ({
      message: item.exits.length ? t('workshop.map.route_limit', { id: item.id, count: tp(MAX_PANEL_EXITS) }) : t('workshop.map.no_exits', { id: item.id }),
      action: () => locate(item.id, 'route'),
    })),
    ...[...mapTopologyIssues(map)].map(issue => ({
      message: issue.message,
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
          tool={tool} pan={pan} snap={snap} brush={brush} selected={selected} readOnly={!!map.locked}
          source={routeSource?.id} route={selectedRoute} seats={tool === 'spawn' ? seats : undefined}
          focus={focus.point} focusEpoch={focus.epoch} resetEpoch={resetEpoch} onClick={click}
          onBox={(ids, additive) => { setDeleting(false); setSelected(new Set(additive ? [...selected, ...ids] : ids)); }}
          onMove={(ids, delta) => commit({ panels: map.panels.map(item => ids.has(item.id) ? { ...item, x: item.x + delta.x, y: item.y + delta.y } : item) }, ids)}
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
          {problems.map((issue, index) => issue.action
            ? <button key={index} className="button secondary map-issue" onClick={issue.action}>{issue.message}</button>
            : <p key={index}>{issue.message}</p>)}
        </>}
      </aside>
    </div>
    {inspection && <ContentDetails item={inspection} close={() => setInspection(undefined)} />}
  </section>;
}

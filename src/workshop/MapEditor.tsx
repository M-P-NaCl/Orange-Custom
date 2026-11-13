import { useState } from 'react';
import { Hand, Link2, MousePointer2, Plus, SquareDashed, Trash2, X } from 'lucide-react';
import { Board } from '../components/Board';
import { ContentDetails, inspectPanel, type Inspection } from '../components/ContentDetails';
import { panelTypes } from '../shared/content';
import {
  MAX_MAP_PANELS, MIN_MAP_PANELS,
  appendSpawnSeat,
  clearSpawnProfile,
  clearSpawnSeat,
  panelIdProblem,
  removePanels,
  renamePanelId,
  setSpawnSeat,
  spawnSeats,
  spawnSeatsMissing,
} from '../shared/mapEditing';
import { PANEL_LABELS, SEAT_COLORS } from '../shared/labels';
import type { MapDefinition, PanelType } from '../shared/types';
import { t, tp } from '../shared/text';

/**
 * FB-071（真人 2026-11-13 13:31，「优化地图制作 / 编辑功能」·阻断）。
 *
 * 原来这一整块挤在 `Workshop.tsx` 里（一张 48 格环形图的起手、只读 ID、逗号文本框手输出生点、
 * 一格一格删、画布不能缩放），真人列了四条「易用度相当欠缺」。这一版按他当面选定的口径重做：
 * ① 新建地图换成 8 格小环（在 `Workshop.tsx` 的 `create('map')`，起手内容在 `shared/sample.ts`）；
 * ② 画布空白处拖框多选、Shift 加选、批量删与批量改类型（格子本身仍可拖，镜头另给空格 / 中键与滚轮）；
 * ③ 格子 ID 改成可编辑，改完整句同步——同步范围与「为什么只同步这张图」都写在 `shared/mapEditing.ts`；
 * ④ 出生点以「在图上按席位点选」为主、每一席一行下拉为兜底，不再手输逗号分隔的 ID。
 *
 * 判定（能不能改、改完剩什么）一律在 `shared/mapEditing.ts`，这里只照它给的结果画界面与提示；
 * 保存时真正的合法性仍由 `shared/content.ts` 的 `validateMap` 兜（出口指向、出生点数量与连通）。
 */
interface Props { map: MapDefinition; onChange: (patch: Partial<MapDefinition>) => void }

/** ID 判定的四种毛病 → 一句人话。判定本身在 `panelIdProblem`，这里只是措辞。 */
const ID_PROBLEM_TEXTS = {
  empty: t('workshop.map.id_empty'),
  invalid: t('workshop.map.id_invalid'),
  reserved: t('workshop.map.id_reserved'),
  duplicate: t('workshop.map.id_duplicate'),
} as const;

export function MapEditor({ map, onChange }: Props) {
  const [selected, setSelected] = useState<string | undefined>(map.panels[0]?.id);
  // 框选出来的那一批（`selected` 仍是属性面板看的单一那一格，两者分开放，删的时候一起删）。
  const [picked, setPicked] = useState<string[]>([]);
  const [tool, setTool] = useState<'select' | 'connect'>('select');
  // FB-071 复验加要求（真人 2026-11-13 15:05：「在工具栏中添加按钮，用于切换框选和拖拽」）：
  // 空白处拖拽干什么由工具条那两颗互斥按钮切——'marquee' 拖框多选、'pan' 挪画布。默认 'pan'（他挑的），
  // 要框选才扳过来。搬格子永远是按住格子拖，不受这颗影响；出生点点选模式也不受这颗影响。
  const [canvasDrag, setCanvasDrag] = useState<'pan' | 'marquee'>('pan');
  const [profile, setProfile] = useState('4');
  // 出生点点选模式：开着它，点格子改的是出生点而不是选中。
  const [spawnPick, setSpawnPick] = useState(false);
  const [idDraft, setIdDraft] = useState<{ panel: string; text: string }>();
  const [notice, setNotice] = useState<{ tone: 'ok' | 'warn'; text: string }>();
  const [inspection, setInspection] = useState<Inspection>();
  const panel = map.panels.find(item => item.id === selected);
  const seats = spawnSeats(map, profile);
  const missing = spawnSeatsMissing(map, profile);
  const filled = seats.filter(Boolean).length;
  const panelId = idDraft && idDraft.panel === selected ? idDraft.text : (panel?.id ?? '');
  const idProblem = panel ? panelIdProblem(idDraft?.text ?? panel.id, map.panels.filter(item => item.id !== panel.id).map(item => item.id)) : null;
  // 出生点每一席的下拉候选：写「ID · 类型」，作者不用记 ID 也能挑到那一格。
  const seatOptions = map.panels.map(item => ({ value: item.id, label: `${item.id} · ${PANEL_LABELS[item.type]}` }));

  function pick(id: string) {
    if (spawnPick) {
      // 点已经占着的格子＝取消那一席（席位编号不串位），否则填进下一个空席。
      const holder = seats.indexOf(id);
      if (holder >= 0) {
        onChange(clearSpawnSeat(map, profile, holder));
        setNotice({ tone: 'warn', text: t('workshop.map.spawn_cleared', { n: tp(holder + 1) }) });
        return;
      }
      const next = appendSpawnSeat(map, profile, id);
      if (next === map) {
        setNotice({ tone: 'warn', text: t('workshop.map.spawn_full', { count: tp(profile) }) });
        return;
      }
      onChange(next);
      setNotice({ tone: 'ok', text: t('workshop.map.spawn_filled', { n: tp(spawnSeats(next, profile).lastIndexOf(id) + 1), id }) });
      return;
    }
    if (tool === 'connect' && selected && selected !== id) {
      onChange({ panels: map.panels.map(item => item.id === selected ? { ...item, exits: [...new Set([...item.exits, id])] } : item) });
      setTool('select');
      return;
    }
    setSelected(id);
    setPicked([]);
    setIdDraft(undefined);
  }
  function togglePick(id: string) {
    setPicked(list => list.includes(id) ? list.filter(item => item !== id) : [...list, id]);
    setSelected(id);
    setIdDraft(undefined);
  }
  function marqueeSelect(ids: string[], additive: boolean) {
    const merged = additive ? [...new Set([...picked, ...ids])] : ids;
    setPicked(merged);
    if (ids.length) setSelected(ids[0]);
    setNotice(merged.length ? { tone: 'ok', text: t('workshop.map.picked_count', { n: tp(merged.length) }) } : undefined);
  }
  function add() {
    const id = `tile-${crypto.randomUUID().slice(0, 6)}`;
    onChange({ panels: [...map.panels, { id, x: 380, y: 300, type: 'neutral', exits: [selected ?? map.panels[0].id] }] });
    setSelected(id);
    setPicked([]);
    setIdDraft(undefined);
    setNotice({ tone: 'ok', text: t('workshop.map.panel_added', { id }) });
  }
  // 删除走「多选那一批」，没多选就删当前这一格——与真人原来的单格删除同一条路，只是现在能一次删一片。
  function remove() {
    const ids = picked.length ? picked : (selected ? [selected] : []);
    if (!ids.length) return;
    const result = removePanels(map, ids);
    if (!result.removed) {
      setNotice({ tone: 'warn', text: t('workshop.map.remove_floor', { min: tp(MIN_MAP_PANELS) }) });
      return;
    }
    onChange(result.map);
    setSelected(result.map.panels[0]?.id);
    setPicked([]);
    setIdDraft(undefined);
    const parts = [t('workshop.map.removed', { n: tp(result.removed) })];
    if (result.relinked) parts.push(t('workshop.map.relinked', { n: tp(result.relinked) }));
    for (const hole of result.openedSeats) parts.push(t('workshop.map.spawn_opened', { count: tp(hole.profile), n: tp(hole.seats) }));
    setNotice({ tone: result.relinked || result.openedSeats.length ? 'warn' : 'ok', text: parts.join(' · ') });
  }
  function commitId() {
    if (!panel || !idDraft || idDraft.panel !== panel.id) { setIdDraft(undefined); return; }
    const problem = panelIdProblem(idDraft.text, map.panels.filter(item => item.id !== panel.id).map(item => item.id));
    if (problem) {
      setNotice({ tone: 'warn', text: ID_PROBLEM_TEXTS[problem] });
      setIdDraft(undefined);
      return;
    }
    const result = renamePanelId(map, panel.id, idDraft.text);
    setIdDraft(undefined);
    if (!result.changed) return;
    onChange(result.map);
    const nextId = idDraft.text.trim();
    setSelected(nextId);
    setPicked(list => list.map(item => item === panel.id ? nextId : item));
    setNotice({ tone: 'ok', text: t('workshop.map.renamed', { id: nextId, n: tp(result.changed) }) });
  }
  function batchType(type: PanelType) {
    if (!picked.length) return;
    const set = new Set(picked);
    onChange({ panels: map.panels.map(item => set.has(item.id) ? { ...item, type } : item) });
    setNotice({ tone: 'ok', text: t('workshop.map.batch_type_done', { n: tp(picked.length), type: PANEL_LABELS[type] }) });
  }
  function setSeat(seat: number, id: string) {
    // 换某一席的格子：这格已被同档另一席占着就两席互换（不会多出一席、也不会撞车），判定在 mapEditing 里。
    onChange(setSpawnSeat(map, profile, seat, id));
  }
  return <section className="panel map-editor">
    <div className="map-tools">
      <button className={`button ${tool === 'select' && !spawnPick ? 'active-tool' : 'secondary'}`} onClick={() => { setTool('select'); setSpawnPick(false); }}><MousePointer2 size={15} />{t('workshop.jsx.182')}</button>
      <button className={`button ${tool === 'connect' && !spawnPick ? 'active-tool' : 'secondary'}`} onClick={() => { setTool('connect'); setSpawnPick(false); }}><Link2 size={15} />{t('workshop.jsx.183')}</button>
      <button className="button secondary" onClick={add} disabled={map.panels.length >= MAX_MAP_PANELS}><Plus size={15} />{t('workshop.jsx.184')}</button>
      {/* FB-071 复验加要求（真人 11-13 15:05）：两颗互斥按钮切「在空白处拖拽干什么」。搬格子仍是按住格子拖，
          与这两颗无关；「在图上点选出生点」也不被它们改动——开着点选时拖空白仍然只是挪画布或框选。 */}
      <button className={`button ${canvasDrag === 'marquee' ? 'active-tool' : 'secondary'}`} aria-pressed={canvasDrag === 'marquee'} onClick={() => setCanvasDrag('marquee')}><SquareDashed size={15} />{t('workshop.map.drag_marquee')}</button>
      <button className={`button ${canvasDrag === 'pan' ? 'active-tool' : 'secondary'}`} aria-pressed={canvasDrag === 'pan'} onClick={() => setCanvasDrag('pan')}><Hand size={15} />{t('workshop.map.drag_pan')}</button>
      {/* FB-071：出生点点选模式——开着它点格子就是在填席位，不再改选中。 */}
      <button className={`button ${spawnPick ? 'active-tool' : 'secondary'}`} aria-pressed={spawnPick} onClick={() => { setSpawnPick(!spawnPick); setTool('select'); }}>{t('workshop.map.spawn_pick')}</button>
      <span className="subtle">{t('workshop.jsxp.25', { p0: tp(map.panels.length) })}</span>
      {picked.length > 0 && <>
        <span className="map-picked-count">{t('workshop.map.picked_count', { n: tp(picked.length) })}</span>
        <button className="button danger" onClick={remove}><Trash2 size={14} />{t('workshop.map.remove_selected', { n: tp(picked.length) })}</button>
        <button className="text-button" onClick={() => { setPicked([]); setNotice(undefined); }}>{t('workshop.map.clear_pick')}</button>
      </>}
    </div>
    <p className="subtle map-canvas-hint">{spawnPick ? t('workshop.map.spawn_mode_hint', { count: tp(profile) }) : t('workshop.map.canvas_hint', { now: canvasDrag === 'marquee' ? t('workshop.map.drag_marquee') : t('workshop.map.drag_pan') })}</p>
    {/* FB-071：画布这层是给镜头工具条当定位祖先的（`.map-editor-canvas` 一直是棋盘那块的容器）。 */}
    <div className="map-editor-canvas">
      <Board map={map} cameraTools marquee={canvasDrag === 'marquee'} multiSelected={picked} onMarqueeSelect={marqueeSelect} onPanelToggle={togglePick}
        spawnSeats={spawnPick ? seats : undefined}
        onInspect={(item, type) => setInspection(inspectPanel(map, item, type))}
        selected={selected} onSelect={pick} onMove={tool === 'select' && !spawnPick ? (id, x, y) => onChange({ panels: map.panels.map(item => item.id === id ? { ...item, x, y } : item) }) : undefined}
        showIds />
    </div>
    <div className="map-panel-inspector">
      {picked.length > 1 && <div className="map-batch-bar">
        <strong>{t('workshop.map.picked_count', { n: tp(picked.length) })}</strong>
        <label>{t('workshop.map.batch_type')}
          <select value="" onChange={event => batchType(event.target.value as PanelType)}>
            <option value="">{t('workshop.map.batch_type_placeholder', { n: tp(picked.length) })}</option>
            {panelTypes.map(type => <option key={type} value={type}>{PANEL_LABELS[type]}</option>)}
          </select>
        </label>
      </div>}
      {panel && <>
        <div className="form-columns">
          {/* FB-071：ID 从只读改成可改。回车或离开输入框才落地，改完整句同步（同步范围见 `shared/mapEditing.ts`）。 */}
          <label>{t('workshop.jsx.185')}
            <input value={panelId} onChange={event => setIdDraft({ panel: panel.id, text: event.target.value })} onBlur={commitId}
              onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); commitId(); } }}
              aria-invalid={!!idProblem} aria-describedby="map-panel-id-help" />
          </label>
          <label>{t('workshop.jsx.186')}
            <select value={panel.type} onChange={event => onChange({ panels: map.panels.map(item => item.id === selected ? { ...item, type: event.target.value as PanelType } : item) })}>
              {panelTypes.map(type => <option key={type} value={type}>{PANEL_LABELS[type]}</option>)}
            </select>
          </label>
        </div>
        <p className="subtle" id="map-panel-id-help">{t('workshop.map.id_hint')}</p>
        <div className="form-columns">
          <label>{t('workshop.jsx.187')}
            <select value={panel.warpGroup ?? 0} disabled={panel.type !== 'warpNode'} onChange={event => onChange({ panels: map.panels.map(item => item.id === selected ? { ...item, warpGroup: Number(event.target.value) } : item) })}>
              {[0, 1, 2, 3].map(n => <option key={n} value={n}>{t('workshop.jsxp.26', { p0: tp(n + 1) })}</option>)}
            </select>
          </label>
          <label className="checkbox-label">
            <input type="checkbox" checked={panel.multiplier === 2} onChange={event => onChange({ panels: map.panels.map(item => item.id === selected ? { ...item, multiplier: event.target.checked ? 2 : 1 } : item) })} />
            {t('workshop.jsx.188')}
          </label>
        </div>
        <div className="exits-list">
          <strong>{t('workshop.jsx.189')}</strong>
          {panel.exits.map(id => <span key={id}>{id}<button onClick={() => onChange({ panels: map.panels.map(item => item.id === selected ? { ...item, exits: item.exits.filter(value => value !== id) } : item) })} aria-label={t('workshopx.9261', { p0: id })}><X size={12} /></button></span>)}
          <button className="text-button danger" onClick={remove}><Trash2 size={14} />{t('workshop.jsx.190')}</button>
        </div>
      </>}
      <div className="spawn-config">
        <div className="form-columns">
          <label>{t('workshop.jsx.191')}
            <select value={profile} onChange={event => { setProfile(event.target.value); setNotice(undefined); }}>{[4, 5, 6, 7, 8].map(n => <option key={n} value={n}>{t('workshop.jsxp.27', { p0: tp(n) })}</option>)}</select>
          </label>
          <label className="checkbox-label">
            <input type="checkbox" checked={spawnPick} onChange={event => { setSpawnPick(event.target.checked); setTool('select'); }} />
            {t('workshop.map.spawn_pick')}
          </label>
        </div>
        {/* FB-071：每一席一行（席位色编号 + 可搜的格子下拉 + 取消按钮），不再是要手打逗号的那一个文本框。 */}
        <div className="map-spawn-rows">
          {seats.map((id, seat) => <div className="map-spawn-row" key={seat}>
            {/* 席位编号的底色与棋盘上那圈出生点徽标同源（`SEAT_COLORS`），两边一眼就能对上。 */}
            <span className="seat-avatar" style={{ background: SEAT_COLORS[seat] }} title={t('workshop.map.spawn_row', { n: tp(seat + 1) })}>{seat + 1}</span>
            <select value={id} onChange={event => setSeat(seat, event.target.value)}>
              <option value="">{t('workshop.map.spawn_none')}</option>
              {seatOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
            {id ? <button className="text-button" onClick={() => onChange(clearSpawnSeat(map, profile, seat))}>{t('workshop.map.spawn_clear_seat', { n: tp(seat + 1) })}</button>
              : <span className="subtle">{t('workshop.map.spawn_empty_seat')}</span>}
          </div>)}
        </div>
        <div className="map-spawn-foot">
          {missing > 0 ? <span className="map-spawn-gap">{t('workshop.map.spawn_missing', { count: tp(profile), n: tp(missing) })}</span>
            : <span className="good">{t('workshop.map.spawn_seats_done', { count: tp(profile), n: tp(filled) })}</span>}
          <button className="text-button" onClick={() => { onChange(clearSpawnProfile(map, profile)); setNotice({ tone: 'warn', text: t('workshop.map.spawn_profile_cleared', { count: tp(profile) }) }); }}>{t('workshop.map.spawn_clear_profile')}</button>
        </div>
      </div>
      {notice?.text && <p className={`map-edit-notice ${notice.tone}`} role="status">{notice.text}</p>}
      <p className="subtle">{t('workshop.jsx.193')}</p>
    </div>
    {inspection && <ContentDetails item={inspection} close={() => setInspection(undefined)} />}
  </section>;
}

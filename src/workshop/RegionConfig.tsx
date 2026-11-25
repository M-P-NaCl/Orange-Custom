import { RegionDialog } from '../components/RegionDialog';
import { regionLabel } from '../shared/regions';
import { useState } from 'react';
import { RegionOverlay } from '../components/RegionOverlay';
import { DEFAULT_REGION, REGION_SHAPES, regionReferenceCounts, regionConfig, type RegionConfig as Config } from '../shared/regions';
import { tx } from '../shared/text';
export function RegionConfig({ config, save }: {
    config: Record<string, unknown>;
    save: (config: Record<string, unknown>) => void;
}) {
    const [open, setOpen] = useState(false), [draft, setDraft] = useState<Config>({ ...DEFAULT_REGION, ...config } as Config), [error, setError] = useState('');
    const set = (key: string, value: unknown) => setDraft(old => ({ ...old, [key]: value }));
    return <><button type="button" onClick={() => { setDraft({ ...DEFAULT_REGION, ...config } as Config); setError(''); setOpen(true); }}>{tx('region.configure')}</button>{open && <RegionDialog title={tx('region.configure')} close={()=>setOpen(false)}><div className="region-config-panel">
 <h3>{tx('region.configure')}</h3><p>{tx('region.origin_hint')}</p>
 <label>{tx('region.shape')}<select aria-label={tx('region.shape')} value={draft.shape} onChange={e => { const shape = e.target.value as Config['shape']; setDraft({ ...draft, shape, references: Math.max(regionReferenceCounts(shape)[0], Math.min(regionReferenceCounts(shape).at(-1)!, draft.references)) }); }}>{REGION_SHAPES.map(shape => <option key={shape} value={shape}>{regionLabel(shape)}</option>)}</select></label>
 <label>{tx('region.references')}<select aria-label={tx('region.references')} value={draft.references} onChange={e => set('references', Number(e.target.value))}>{regionReferenceCounts(draft.shape).map(n => <option key={n}>{n}</option>)}</select></label>
 {(['movable', 'rotatable', 'includeKO'] as const).map(key => <label key={key}><input type="checkbox" checked={draft[key]} disabled={key === 'movable' && draft.references > 0 || key === 'rotatable' && draft.references === 2} onChange={e => set(key, e.target.checked)}/>{regionLabel(key)}</label>)}
 {/* 真人 2026-11-26 加的一条：排掉第一个参照（原点／圆心／线段起点）接的那位玩家，默认不勾＝不排除。
     0 参照的形状没有基准可排，那颗勾直接禁用（`regionConfig` 里也把这一条按 false 收，两边同一个说法）；
     悬停说明写清「参照接格子时没有人可排」，免得作者勾了找不到效果。 */}
 <label><input type="checkbox" title={tx('region.exclude_origin_hint')} checked={draft.excludeOriginPlayer} disabled={draft.references === 0} onChange={e => set('excludeOriginPlayer', e.target.checked)}/>{regionLabel('excludeOriginPlayer')}</label>
 <svg viewBox="-180 -180 360 360" className="region-shape-preview"><RegionOverlay instant region={{ ...draft, x: 0, y: 0, angle: 0, size: 120, width: 48, aperture: 270 }} panels={[]}/><path d="M -8 0 H 8 M 0 -8 V 8" stroke="currentColor"/></svg>
 {draft.shape === 'polygon' && <fieldset><legend>{tx('region.vertices')}</legend>{draft.vertices.map((p, i) => <div className="region-vertex" key={i}>{['x', 'y'].map(key => <label key={key}>{`${i + 1} ${key}`}<input type="number" value={p[key as 'x' | 'y']} onChange={e => set('vertices', draft.vertices.map((v, j) => j === i ? { ...v, [key]: Number(e.target.value) } : v))}/></label>)}<button disabled={draft.vertices.length <= 3} onClick={() => set('vertices', draft.vertices.filter((_, j) => i !== j))}>{tx('region.remove_vertex')}</button></div>)}<button disabled={draft.vertices.length >= 32} onClick={() => set('vertices', [...draft.vertices, { x: 0, y: 100 }])}>{tx('region.add_vertex')}</button></fieldset>}
 <p>{tx('region.change_warning')}</p>{error && <p role="alert">{error}</p>}<button onClick={() => { try {
            save({ ...regionConfig({ ...draft }) });
            setOpen(false);
        }
        catch (e) {
            setError(String((e as Error).message));
        } }}>{tx('region.save')}</button><button onClick={() => setOpen(false)}>{tx('region.close')}</button>
 </div></RegionDialog>}</>;
}

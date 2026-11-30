import { RegionDialog } from '../components/RegionDialog';
import { ShapeEditor } from './ShapeEditor';
import { regionLabel } from '../shared/regions';
import { useState } from 'react';
import { RegionOverlay } from '../components/RegionOverlay';
import { DEFAULT_REGION, REGION_SHAPES, regionReferenceCounts, regionConfig, type RegionConfig as Config } from '../shared/regions';
import { tx } from '../shared/text';
import { HelpTip } from '../components/HelpTip';
export function RegionConfig({ config, save }: {
    config: Record<string, unknown>;
    save: (config: Record<string, unknown>) => void;
}) {
    const [open, setOpen] = useState(false), [draft, setDraft] = useState<Config>({ ...DEFAULT_REGION, ...config } as Config), [error, setError] = useState('');
    const set = (key: string, value: unknown) => setDraft(old => ({ ...old, [key]: value }));
    return <><button type="button" onClick={() => { setDraft({ ...DEFAULT_REGION, ...config } as Config); setError(''); setOpen(true); }}>{tx('region.configure')}</button>{open && <RegionDialog title={tx('region.configure')} close={()=>setOpen(false)}><div className="region-config-panel">
 <h3>{tx('region.configure')}<HelpTip text={tx('region.origin_hint')} /></h3>
 <label>{tx('region.shape')}<select aria-label={tx('region.shape')} value={draft.shape} onChange={e => { const shape = e.target.value as Config['shape']; setDraft({ ...draft, shape, references: Math.max(regionReferenceCounts(shape)[0], Math.min(regionReferenceCounts(shape).at(-1)!, draft.references)) }); }}>{REGION_SHAPES.map(shape => <option key={shape} value={shape}>{regionLabel(shape)}</option>)}</select></label>
 <label>{tx('region.references')}<select aria-label={tx('region.references')} value={draft.references} onChange={e => set('references', Number(e.target.value))}>{regionReferenceCounts(draft.shape).map(n => <option key={n}>{n}</option>)}</select></label>
 {(['movable', 'rotatable', 'includeKO'] as const).map(key => <label key={key}><input type="checkbox" checked={draft[key]} disabled={key === 'movable' && draft.references > 0 || key === 'rotatable' && draft.references === 2} onChange={e => set(key, e.target.checked)}/>{regionLabel(key)}</label>)}
 {/* 真人 2026-11-26 加的一条：排掉第一个参照（原点／圆心／线段起点）接的那位玩家，默认不勾＝不排除。
     0 参照的形状没有基准可排，那颗勾直接禁用（`regionConfig` 里也把这一条按 false 收，两边同一个说法）；
     悬停说明写清「参照接格子时没有人可排」，免得作者勾了找不到效果。 */}
 <label><input type="checkbox" title={tx('region.exclude_origin_hint')} checked={draft.excludeOriginPlayer} disabled={draft.references === 0} onChange={e => set('excludeOriginPlayer', e.target.checked)}/>{regionLabel('excludeOriginPlayer')}</label>
 {/* 自定义形状改成直接编辑（真人 2026-11-26：逐点填坐标「手工调整时非常不直观且难以估测形状」）：
     多边形那一侧换成画布上直接增／删／拖顶点，逐点输入收进编辑器里的折叠区，两边双向同步。
     那张 220×180 的小预览对多边形是重复的（编辑器用的就是同一份画法，还更大），所以只留给其他几种形状；
     `<RegionOverlay instant` 这条写法保留着，预览与实机仍是同一份东西（tests/region-visual.test.ts 钉这一条）。 */}
 {draft.shape !== 'polygon' && <svg viewBox="-180 -180 360 360" className="region-shape-preview"><RegionOverlay instant region={{ ...draft, x: 0, y: 0, angle: 0, size: 120, width: 48, aperture: 270 }} panels={[]}/><path d="M -8 0 H 8 M 0 -8 V 8" stroke="currentColor"/></svg>}
 {draft.shape === 'polygon' && <ShapeEditor vertices={draft.vertices} change={next => setDraft(old => ({ ...old, vertices: next }))}/>}
 <p>{tx('region.change_warning')}</p>{error && <p role="alert">{error}</p>}
 {/* 真人 2026-11-26：「目前区域形状窗口下方的保存和关闭只是能点的文本，应该改成正式的按钮」。这两颗以前是裸
     `<button>`，全站那条 button 复位把它们压成了文本样子（弹窗里只有 `.region-modal button{margin}` 一条）。
     现在走「预览区域／选定区域」那两张窗口同一份底部条与同一档按钮类：关闭＝次要、保存＝主要且靠右
     （`.region-footer .button.primary{margin-left:auto}`），面板滚动时它跟着（`.region-footer` 是 sticky）。 */}
 <div className="region-footer"><button type="button" className="button secondary" onClick={() => setOpen(false)}>{tx('region.close')}</button><button type="button" className="button primary" onClick={() => { try {
            save({ ...regionConfig({ ...draft }) });
            setOpen(false);
        }
        catch (e) {
            setError(String((e as Error).message));
        } }}>{tx('region.save')}</button></div>
 </div></RegionDialog>}</>;
}

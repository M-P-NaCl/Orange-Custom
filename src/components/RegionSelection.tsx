import { RegionDialog, RegionDialogHeader } from './RegionDialog';
import { regionLabel } from '../shared/regions';
import { useEffect, useState } from 'react';
import { Board } from './Board';
import { RegionOverlay } from './RegionOverlay';
import { regionHits, regionAnswer, type Region } from '../shared/regions';
import type { PlayerView } from '../shared/types';
import { t } from '../shared/text';
export function RegionSelection({ initial, game, confirm, close, preview = false, owner, children }: {
    children?: import('react').ReactNode;
    initial: Region;
    game: PlayerView;
    confirm?: (value: string) => void;
    close?: () => void;
    preview?: boolean;
    /** 这次范围的发动者席位 ID；传了整层用他的座位色上色，没传回落到默认蓝。 */
    owner?: string;
}) {
    const [region, setRegion] = useState(initial), [pan, setPan] = useState(false);
    // 只有基准区域真的变了才回到基准。按对象身份重置会在每一次房间推送时抹掉操作者现场调到一半的位置：
    // 联机端每收一份快照都重新解析出新对象（`choice.area` 换一份），于是对面发一句聊天、观众进门或席位
    // 掉线重连，都会把已经拖好的区域弹回原点。序列化成一份可比的内容，内容没变就不重置。
    const base = JSON.stringify(initial);
    useEffect(() => setRegion(initial), [base]);
    const map = game.catalog.maps[game.mapId], hits = regionHits(region, map.panels, game.players);
    return <RegionDialog title={t(preview ? 'region.preview' : 'region.title')} close={close}><div className="region-selection-panel">
 <RegionDialogHeader title={t(preview ? 'region.preview' : 'region.title')} close={close} /><p>{t(preview ? 'region.preview_hint' : 'region.help')}</p>
 {children}<div className="region-tools">{(['x', 'y', 'angle'] as const).map(key => <label key={key}>{regionLabel(key)}<input type="number" value={region[key]} disabled={key === 'angle' ? !region.rotatable || region.shape === 'sector' && region.aperture === 360 : !region.movable} onChange={e => { const n = Number(e.target.value); if (Number.isFinite(n) && Math.abs(n) <= 1000000)
        setRegion({ ...region, [key]: n }); }}/></label>)}<button aria-pressed={pan} onClick={() => setPan(!pan)}>{t('region.pan')}</button><button onClick={() => setRegion(initial)}>{t('region.reset')}</button></div>
 <Board map={map} game={game} cameraTools overlay={<RegionOverlay instant region={region} panels={map.panels} players={game.players} owner={owner} change={setRegion} pan={pan}/>}/>
 <div className="region-footer"><p role="status">{t('region.count', { panels: hits.panels.length, units: hits.units.length })}</p><p>{game.players.filter(p => hits.units.includes(p.id)).map(p => p.name).join('、')}</p>
 {confirm && <button className="button primary" onClick={() => confirm(regionAnswer(region))}>{t('region.confirm')}</button>}
 </div></div></RegionDialog>;
}

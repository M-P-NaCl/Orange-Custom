import { RegionDialog } from './RegionDialog';
import { regionLabel } from '../shared/regions';
import { useEffect, useState } from 'react';
import { Board } from './Board';
import { RegionOverlay } from './RegionOverlay';
import { regionHits, regionAnswer, type Region } from '../shared/regions';
import type { PlayerView } from '../shared/types';
import { t } from '../shared/text';
export function RegionSelection({ initial, game, confirm, close, preview = false, children }: {
    children?: import('react').ReactNode;
    initial: Region;
    game: PlayerView;
    confirm?: (value: string) => void;
    close?: () => void;
    preview?: boolean;
}) {
    const [region, setRegion] = useState(initial), [pan, setPan] = useState(false);
    useEffect(() => setRegion(initial), [initial]);
    const map = game.catalog.maps[game.mapId], hits = regionHits(region, map.panels, game.players);
    return <RegionDialog title={t(preview ? 'region.preview' : 'region.title')} close={close}><div className="region-selection-panel">
 <h3>{t(preview ? 'region.preview' : 'region.title')}</h3><p>{t(preview ? 'region.preview_hint' : 'region.help')}</p>
 {children}<div className="region-tools">{(['x', 'y', 'angle'] as const).map(key => <label key={key}>{regionLabel(key)}<input type="number" value={region[key]} disabled={key === 'angle' ? !region.rotatable || region.shape === 'sector' && region.aperture === 360 : !region.movable} onChange={e => { const n = Number(e.target.value); if (Number.isFinite(n) && Math.abs(n) <= 1000000)
        setRegion({ ...region, [key]: n }); }}/></label>)}<button aria-pressed={pan} onClick={() => setPan(!pan)}>{t('region.pan')}</button><button onClick={() => setRegion(initial)}>{t('region.reset')}</button></div>
 <Board map={map} game={game} cameraTools overlay={<RegionOverlay region={region} panels={map.panels} change={setRegion} pan={pan}/>}/>
 <div className="region-footer"><p role="status">{t('region.count', { panels: hits.panels.length, units: hits.units.length })}</p><p>{game.players.filter(p => hits.units.includes(p.id)).map(p => p.name).join('、')}</p>
 {confirm && <button className="button primary" onClick={() => confirm(regionAnswer(region))}>{t('region.confirm')}</button>}{close && <button onClick={close}>{t('region.close')}</button>}
 </div></div></RegionDialog>;
}

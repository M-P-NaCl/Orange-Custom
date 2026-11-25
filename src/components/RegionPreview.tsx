import { RegionDialog, RegionDialogHeader } from './RegionDialog';
import { useMemo, useState } from 'react';
import { regionPreviews, type RegionPreviewItem } from '../shared/regionPreview';
import { regionPorts, resolveRegion } from '../shared/regions';
import type { Definition, PlayerView, Value } from '../shared/types';
import { isReference } from '../shared/graph/types';
import { RegionSelection } from './RegionSelection';
import { t } from '../shared/text';
export function RegionPreview({ work, game, self, close }: {
    work: Definition;
    game: PlayerView;
    self: string;
    close: () => void;
}) {
    const items = useMemo(() => regionPreviews(work, game, self), [work, game, self]), [selected, setSelected] = useState(items[0]?.id);
    const item = items.find(i => i.id === selected);
    return <>{item ? <PreviewItem key={item.id} item={item} game={game} self={self} close={close} navigation={<label>{t('region.title')}<select value={selected} onChange={e => setSelected(e.target.value)}>{items.map(i => <option key={i.id} value={i.id}>{i.label}</option>)}</select></label>}/> : <RegionDialog title={t('region.preview')} close={close}><div className="region-config-panel"><RegionDialogHeader title={t('region.preview')} close={close}/><p>{t('region.empty')}</p></div></RegionDialog>}</>;
}
function PreviewItem({ item, game, self, close, navigation }: {
    item: RegionPreviewItem;
    game: PlayerView;
    self: string;
    close: () => void;
    navigation: import('react').ReactNode;
}) {
    const map = game.catalog.maps[game.mapId], ports = regionPorts(item.node.config);
    const [values, setValues] = useState<Record<string, Value>>(() => Object.fromEntries(ports.map(p => [p.id, (isReference(item.values[p.id]) && (item.values[p.id] as {$ref:string}).$ref === 'unit' ? {...item.values[p.id] as object,$ref:'player'} as Value : item.values[p.id]) ?? (['origin', 'end'].includes(p.id) ? { $ref: 'panel', id: p.id === 'origin' ? (game.players.find(p => p.id === self)?.position ?? map.panels[0].id) : (map.panels.find(p => p.id !== game.players.find(p => p.id === self)?.position)?.id ?? map.panels[1].id) } : p.default ?? 0)])));
    let error = '', region;
    try {
        region = resolveRegion(item.node.config, values, v => { if (!isReference(v))
            throw new Error(t('region.invalid')); const id = v.$ref === 'panel' ? v.id : game.players.find(p => p.id === v.id)?.position; const p = map.panels.find(p => p.id === id); if (!p)
            throw new Error(t('region.invalid')); return p; });
    }
    catch (e) {
        error = (e as Error).message;
    }
    const controls = <>{navigation}<details open={item.unknown.length > 0}><summary>{t('region.preview_params')}</summary><div className="region-tools">{ports.filter(p => p.id !== 'actor').map(p => <label key={p.id}>{p.label}{item.unknown.includes(p.id) && <small title={t('region.unknown')}>{t('region.pending')}</small>}{['origin', 'end'].includes(p.id) ? <select value={isReference(values[p.id]) ? `${(values[p.id] as {
        $ref: string;
        id: string;
    }).$ref}:${(values[p.id] as {
        id: string;
    }).id}` : ''} onChange={e => { const [kind, ...rest] = e.target.value.split(':'); setValues({ ...values, [p.id]: { $ref: kind as 'panel' | 'player', id: rest.join(':') } }); }}>{game.players.map(p => <option key={p.id} value={`player:${p.id}`}>{p.name}</option>)}{map.panels.map(p => <option key={p.id} value={`panel:${p.id}`}>{p.label ?? p.id}</option>)}</select> : <input type="number" value={typeof values[p.id] === 'number' ? values[p.id] as number : 0} onChange={e => setValues({ ...values, [p.id]: Number(e.target.value) })}/>}</label>)}</div></details>{error && <p role="alert">{error}</p>}</>;
    return region ? <RegionSelection initial={region} game={game} close={close} preview owner={self}>{controls}</RegionSelection> : <RegionDialog title={t('region.preview')} close={close}><div className="region-config-panel"><RegionDialogHeader title={t('region.preview')} close={close}/>{controls}</div></RegionDialog>;
}

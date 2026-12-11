import { useState } from 'react';
import { Dices, Wrench } from 'lucide-react';
import type { Definition, MapDefinition } from '../shared/types';
import { contentWorkLabel } from '../shared/labels';
import { CardText } from './CardText';
import { Board } from './Board';
import { CardArt } from './CardArt';
import { CardTags } from './CardTags';
import { FlavorText } from './FlavorText';
import { NameRuby } from './NameRuby';
import { t, tp } from '../shared/text';

/**
 * FB-037：主页随机展示一件本机作品，免得概览页只是一句口号加两个按钮。
 * 每次打开主页（组件挂载）抽一次；「换一件」手动重抽。作品库是异步读进来的，
 * 所以随机下标按「本次挂载的随机盐 % 作品数」算：库读完后仍会换一次，
 * 但同一次挂载内不会因为重渲染而反复跳。
 * 卡片与角色显示卡面（复用工坊的 CardArt，有插画用插画、没有用占位图形），
 * 地图显示整体外观（复用棋盘的地图预览，棋盘配色不参与主题、沿用 FB-010 口径）。
 */
export function HomeShowcase({ works, onEdit, onInspect }: {
  works: Definition[];
  onEdit: (work: Definition) => void;
  onInspect: (work: Definition) => void;
}) {
  const [salt] = useState(() => Math.floor(Math.random() * 1_000_000));
  const [draw, setDraw] = useState(0);
  // 储备效果是卡片内部的一层加成，没有独立卡面，不参与随机展示。
  const pool = works.filter(work => (work.kind !== 'reserve' && work.kind !== 'global'));
  if (!pool.length) return null;
  const work = pool[(salt + draw * 7919) % pool.length];
  const map = work.kind === 'map' ? work as MapDefinition : undefined;
  return <section className="panel home-showcase" aria-label={t('room.ui.s227')}>
    <div className="section-heading"><h2>{t('room.ui.s227')}</h2><button className="button secondary" onClick={() => setDraw(value => value + 1)}><Dices size={15} />{t('room.ui.jsx.20')}</button></div>
    <div className="home-showcase-body">
      {map
        ? <div className="home-showcase-map" aria-label={t('roomx.5268', { p0: map.name })}><Board map={map} small /></div>
        : <div className="home-showcase-art"><CardArt item={work} large />{work.kind === 'card' && <CardTags tags={work.tags} />}</div>}
      <div className="home-showcase-copy">
        <span className="small-label">{t('room.ui.jsxp.8', { p0: tp(contentWorkLabel(work)), p1: tp(work.revision) })}</span>
        <h3><NameRuby text={work.nameRuby} />{work.name}</h3>
        <p><CardText text={work.description || t('room.ui.s228')} /></p>
        <FlavorText text={work.flavorText} />
        <div className="home-showcase-meta"><span>{work.author ? t('roomx.5280', { p0: work.author }) : t('room.ui.s229')}</span><span>{work.id}</span></div>
        <div className="inline-actions">
          <button className="button secondary" onClick={() => onInspect(work)}>{t('room.ui.jsx.21')}</button>
          <button className="button primary" onClick={() => onEdit(work)}><Wrench size={15} />{t('room.ui.jsx.22')}</button>
        </div>
      </div>
    </div>
  </section>;
}

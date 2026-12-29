import { useEffect, useState } from 'react';
import type { Catalog, GameEvent } from '../shared/types';
import { contentWorkLabel } from '../shared/labels';
import { findReserve } from '../engine/reserves';
import { findActiveDefinition } from '../shared/active';
import { t, tp } from '../shared/text';

/**
 * FB-033：对局日志也要写明来源。
 * 优先用引擎随事件下发的 `presentation.source`（FB-004 已经把它格式化成
 * 「卡片「X」/ 角色「X」/ 地图「X」/ 储备效果「X」」），弹窗与日志因此永远是同一套措辞；
 * 没有演出数据的条目（纯日志类事件）再按 `sourceId` 反查作品名兜一条。
 * 两处都没有就不显示来源行——掷骰、移动这类系统事件不硬贴来源。
 */
export function logEventSource(event: GameEvent, catalog?: Catalog): string | undefined {
  const fromPresentation = event.presentation ? (event.presentation as { source?: string }).source : undefined;
  if (fromPresentation) return fromPresentation;
  if (!event.sourceId || !catalog) return undefined;
  // DEV-249：与 helpers.presentationOrigin 同一把查法补上主动效果一档——否则主动效果名下
  // 那些没有演出数据的纯日志（保留哪一份随从、跳过选择、结算完成……）在日志里不显示来源行。
  const definition = catalog.cards[event.sourceId] ?? catalog.characters[event.sourceId]
    ?? catalog.maps[event.sourceId] ?? findReserve(catalog, event.sourceId) ?? findActiveDefinition(catalog, event.sourceId);
  return definition ? `${contentWorkLabel(definition)}「${definition.name}」` : undefined;
}

export function MatchLog({ events, open = true, catalog, onInspectFault, onInspectCard }: {
  events: GameEvent[];
  open?: boolean;
  catalog?: Catalog;
  onInspectFault?: (sourceId: string, blockId?: string) => void;
  onInspectCard: (cardId: string) => void;
}) {
  // FB-078（真人 2026-11-13 22:15：「移动日志显示非常碎」）：走一格那种步骤事件照旧随快照下发
  // （棋盘的一步步演出、走过的轨迹、分叉预览都读它），但引擎把它们标成 `logHidden`，
  // 日志这边只按那一个标记过滤——汇总条数也跟着过滤后的走，不然「日志 N 条」和屏幕上的条数会对不上。
  const shown = events.filter(event => !event.logHidden);
  const [expanded, setExpanded] = useState(open);
  useEffect(() => setExpanded(open), [open]);
  return <details className="panel match-log" open={expanded} onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary>{t('room.ui.jsx.23')}<span>{t('room.ui.jsxp.9', { p0: tp(shown.length) })}</span></summary>
    <div className="event-log" tabIndex={0} aria-label={t('room.ui.s240')}>
      {shown.length === 0 && <p>{t('room.ui.jsx.24')}</p>}
      {[...shown].reverse().map(event => <div className={`log-entry log-${event.kind}`} key={event.seq}>
        <span>{t('roomx.5260', { p0: tp(event.chapter) })}</span>
        <p>{event.text}{event.card && <> <button type="button" className="text-button log-card-link" onClick={() => onInspectCard(event.card!.id)}>{event.card.name}</button></>}</p>
        {(() => { const source = logEventSource(event, catalog); return source ? <small className="log-source">{source}</small> : null; })()}
        {event.blockId && <small>{t('room.ui.jsxp.10', { p0: tp(event.blockId) })}</small>}
        {onInspectFault && event.kind === 'error' && event.sourceId && <button className="text-button" onClick={() => onInspectFault(event.graphDefinitionId ?? event.sourceId!, event.blockId)}>{t('room.ui.jsx.25')}</button>}
      </div>)}
    </div>
  </details>;
}

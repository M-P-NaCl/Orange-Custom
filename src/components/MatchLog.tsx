import type { GameEvent } from '../shared/types';

export function MatchLog({ events, open = true, onInspectFault, onInspectCard }: {
  events: GameEvent[];
  open?: boolean;
  onInspectFault?: (sourceId: string, blockId?: string) => void;
  onInspectCard: (cardId: string) => void;
}) {
  return <details className="panel match-log" open={open}>
    <summary>对局日志 <span>最近 {events.length} 条</span></summary>
    <div className="event-log" tabIndex={0} aria-label="对局日志，最新记录在前">
      {events.length === 0 && <p>暂无记录</p>}
      {[...events].reverse().map(event => <div className={`log-entry log-${event.kind}`} key={event.seq}>
        <span>第 {event.chapter} 轮</span>
        <p>{event.text}{event.card && <> <button type="button" className="text-button log-card-link" onClick={() => onInspectCard(event.card!.id)}>{event.card.name}</button></>}</p>
        {event.blockId && <small>节点 {event.blockId}</small>}
        {onInspectFault && event.kind === 'error' && event.sourceId && <button className="text-button" onClick={() => onInspectFault(event.sourceId!, event.blockId)}>查看出错节点</button>}
      </div>)}
    </div>
  </details>;
}

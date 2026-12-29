import { useEffect, useRef, useState } from 'react';
import { Send } from 'lucide-react';
import type { ChatMessage } from '../shared/types';
import { t, tp } from '../shared/text';

/**
 * FB-029：局内文字聊天。消息由服务端清洗后随房间快照广播（最近 60 条），
 * 真人席位与观战席位都能发、都能看；它不进对局事件、不参与演出队列，
 * 所以正在播放弹窗时也能打字发送，不会被「等待中…」挡住。
 * 沙盒（工坊对局沙盒）没有联机通道，不渲染这个面板。
 */
export function GameChat({ messages, me, canSend, onSend, open = true }: {
  messages: ChatMessage[];
  /** 当前连接的席位 ID，用来把自己的发言标出来。 */
  me?: string;
  canSend: boolean;
  onSend: (text: string) => void;
  /** 全屏视图默认收起浮窗；标准视图保持原有展开状态。 */
  open?: boolean;
}) {
  const [draft, setDraft] = useState('');
  const [expanded, setExpanded] = useState(open);
  useEffect(() => setExpanded(open), [open]);
  const list = useRef<HTMLDivElement>(null);
  const newest = messages.at(-1)?.id;
  // 只在真的来了新消息时滚到底，玩家往上翻记录时不会被强行拽回去。
  useEffect(() => { const node = list.current; if (node) node.scrollTop = node.scrollHeight; }, [newest]);
  function send() {
    const text = draft.trim();
    if (!text || !canSend) return;
    onSend(text.slice(0, 200));
    setDraft('');
  }
  return <details className="panel chat-panel" open={expanded} onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary>{t('room.ui.jsx.11')}<span>{t('room.ui.jsxp', { p0: tp(messages.length) })}</span></summary>
    <div className="chat-log" ref={list} tabIndex={0} aria-label={t('room.ui.s234')}>
      {messages.length === 0 && <p>{t('room.ui.jsx.12')}</p>}
      {messages.map(message => <div key={message.id} className={`chat-entry ${message.from === me ? 'mine' : ''}`} title={new Date(message.at).toLocaleString()}>
        <span>{message.name}{message.from === me && <small>{t('room.ui.jsx.13')}</small>}</span>
        <p>{message.text}</p>
      </div>)}
    </div>
    {canSend && <div className="chat-form">
      <input value={draft} maxLength={200} placeholder={t('room.ui.s235')} aria-label={t('room.ui.s236')}
        onChange={event => setDraft(event.target.value)}
        onKeyDown={event => {
          // 输入法组词期间的回车属于选词，不能当发送。
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); send(); }
        }} />
      <button type="button" className="button secondary" disabled={!draft.trim()} onClick={send}><Send size={14} />{t('room.ui.jsx.14')}</button>
    </div>}
  </details>;
}

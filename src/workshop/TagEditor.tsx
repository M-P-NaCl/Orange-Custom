import { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { t } from '../shared/text';
import { HelpTip } from '../components/HelpTip';
// FB-104：这颗能删的标签胶囊与列表、明细那几处同一个色相（按标签文字哈希）。
import { tagChipStyle } from '../shared/tagPalette';

const MAX_TAGS = 16;
const MAX_LENGTH = 24;

/**
 * FB-038：作品标签改成「一个个独立标签」的增删控件。
 * 早先是一个输入框，靠顿号 / 逗号 / 空格分隔，改一个标签得把整串重打、
 * 还得小心别敲出空标签。现在每个标签是一颗胶囊（点叉号删一个），
 * 末尾「＋ 添加标签」点开输入框，回车或失焦即加一个（自动 trim、掐 24 字、去重、最多 16 个），
 * Esc 取消本次输入。数据仍是 `Definition.tags: string[]`，内容版本与 .ojpack 格式不变，
 * 作品库搜索与效果节点「包含」判断的口径也不变。
 */
export function TagEditor({ label = t('workshop.s224'), hint, tags, onChange }: {
  label?: string;
  // FB-123（真人 2026-11-30）：这一栏的说明收进标题后的问号（原生 title 悬停才显示），下方不再摊一段小字。
  hint?: string;
  tags: string[];
  onChange: (tags: string[]) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState('');
  function commit() {
    const value = draft.trim().slice(0, MAX_LENGTH);
    setDraft('');
    setAdding(false);
    if (!value || tags.includes(value) || tags.length >= MAX_TAGS) return;
    onChange([...tags, value]);
  }
  return <div className="tag-editor">
    <span className="tag-editor-title">{label}<small>{tags.length} / {MAX_TAGS}</small><HelpTip text={hint} /></span>
    <div className="tag-editor-chips">
      {tags.map((tag, index) => <span className="tag-editor-chip" key={`${tag}:${index}`} style={tagChipStyle(tag)}>
        <em>#{tag}</em>
        <button type="button" aria-label={t('workshopx.9295', { p0: tag })} title={t('workshopx.9295', { p0: tag })} onClick={() => onChange(tags.filter((_, position) => position !== index))}><X size={12} /></button>
      </span>)}
      {adding
        ? <input className="tag-editor-input" autoFocus type="text" aria-label={t('workshop.s225')} placeholder={t('workshop.s226')}
          value={draft} maxLength={MAX_LENGTH}
          onChange={event => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={event => {
            // 输入法组词期间的回车属于选词；Esc 取消这次输入。
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); commit(); }
            else if (event.key === 'Escape') { event.preventDefault(); setDraft(''); setAdding(false); }
          }} />
        : <button type="button" className="tag-editor-add" disabled={tags.length >= MAX_TAGS}
          aria-label={t('workshop.s227')} title={tags.length >= MAX_TAGS ? t('workshopx.9282', { p0: MAX_TAGS }) : t('workshop.s228')}
          onClick={() => setAdding(true)}><Plus size={12} />{t('workshop.s227')}</button>}
    </div>
  </div>;
}

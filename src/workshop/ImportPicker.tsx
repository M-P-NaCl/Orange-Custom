import { useMemo, useState } from 'react';
import { t, tp } from '../shared/text';
import { HelpTip, helpText } from '../components/HelpTip';
import { Search, X } from 'lucide-react';
import type { ContentKind, Definition } from '../shared/types';
import { CARD_LABELS, CONTENT_KIND_LABELS, contentWorkLabel } from '../shared/labels';
// 动态费用（真人 2026-11-19）：导入清单里的费用读数与明细同源（局外显示「不定」）。
import { cardCostText } from '../shared/cardCost';
import { definitionReferenceIds, importReferenceClosure, pickPack } from '../client/importPlan';
import { inlineReservesOf } from '../shared/inlineReserves';
// FB-104（真人 2026-11-25 01:09）：导入清单里的标签胶囊与作品库、明细同一色相。
import { tagChipStyle } from '../shared/tagPalette';

// FB-042：批量导入的作品勾选面板。
// 需求三条都在这里落地：① 可搜索、可按作品类型筛、一键勾选 / 取消当前结果；
// ② 存在引用关系的作品一起勾——被引用的那份若本机库里没有，就随引用作品自动勾上（复选框锁住）；
// ③ 会导致覆盖的作品专门标出来，默认不勾，除非有别的新作品引用了这份更新过的老作品。
// 界面落点与「导出方式」「内容包密码」同一层、同一款式（见 styles.css 的 .import-lock-*）。

/** 一份候选作品：来自哪个内容包、是不是只读导入的、库里同 ID 作品现在第几版（undefined = 库里没有）。
 *  FB-047 返工又加了一个可选面 `same`：与「这份清单要写进的目标」（房间内 / 本机工坊）里那份一字不差。
 *  它与 `revision` 都不会被默认勾上，区别只在徽标怎么说、勾上之后有没有用。 */
export interface ImportCandidate { definition: Definition; pack: string; readonly: boolean; revision?: number; whole?: boolean; same?: boolean }
export interface ImportSummary { total: number; overwritten: number; readonly: number }

/** 一件作品在房间里的版本冲突（FB-047）：房主要选采用哪一版，还能把落选那版另存副本。 */
export interface ImportConflictVersion { key: string; label: string; detail: string; authorName?: string; definition: Definition; hash: string }
export interface ImportConflict { id: string; roomHash?: string; roomDefinition?: Definition; roomLabel?: string; options: ImportConflictVersion[] }

interface Props {
  candidates: ImportCandidate[];
  close: () => void;
  confirm: (definitions: Definition[], summary: ImportSummary) => void;
  /** FB-047：面板文案与确认按钮可换（同一套勾选 / 引用闭包口径，房间里叫「分享」不叫「导入」）。 */
  title?: string; closeLabel?: string; confirmLabel?: string; intro?: string;
  /** FB-047：一句常显说明（例如「加入工坊的作品一律只读」），跟在列表下面。 */
  note?: string;
  /** FB-047：版本冲突（按内容 ID）。给了才会渲染「用哪一版」的单选与「保留双方」复选框。 */
  conflicts?: ImportConflict[];
  /** FB-047 返工：这份清单最终写进哪里（本局房间 / 本机工坊）。只影响「已在 · 内容相同」与「会覆盖」
   *  两颗徽标和摘要的措辞——判定本身在调用方按目标现算内容哈希，缺省沿用工坊导入那套旧措辞。 */
  target?: 'workshop' | 'room';
  adopt?: Record<string, string>;
  onAdopt?: (next: Record<string, string>) => void;
}

export function ImportPicker({ candidates, close, confirm, title = t('workshop.value_0.5'), closeLabel = t('workshop.value_1.4'), confirmLabel = t('workshop.value_2.3'), intro, note, conflicts = [], target = 'workshop', adopt = {}, onAdopt }: Props) {
  const works = useMemo(() => candidates.map(item => item.definition), [candidates]);
  // 「目标里已经有这件」的两种形态都算已有：一字不差与同 ID 内容不同（FB-047 返工）。
  const existing = useMemo(() => new Set(candidates
    .filter(item => item.revision !== undefined || item.same)
    .map(item => item.definition.id)), [candidates]);
  // 默认勾选 = 除「目标里已有」之外的全部；被别项引用的那些一开始不进勾选集，
  // 这样它们会由闭包补进来并标成「随引用作品自动勾选」（复选框锁住），而不是让人误以为是自选的。
  const [picked, setPicked] = useState<Set<string>>(() => {
    const already = new Set(candidates
      .filter(item => item.revision !== undefined || item.same)
      .map(item => item.definition.id));
    const referenced = new Set(candidates
      .filter(item => !already.has(item.definition.id))
      .flatMap(item => definitionReferenceIds(item.definition)));
    return new Set(candidates
      .filter(item => !already.has(item.definition.id) && !referenced.has(item.definition.id))
      .map(item => item.definition.id));
  });
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<ContentKind | 'all'>('all');
  const { selected, auto } = useMemo(() => importReferenceClosure(works, picked, existing), [works, picked, existing]);
  const packs = useMemo(() => [...new Set(candidates.map(item => item.pack))], [candidates]);
  const trimmedQuery = query.trim().toLowerCase();
  const visible = candidates.filter(item =>
    (kind === 'all' || item.definition.kind === kind)
    && `${item.definition.name} ${item.definition.author} ${item.definition.id} ${(item.definition.tags ?? []).join(' ')}`.toLowerCase().includes(trimmedQuery));
  const visibleChecked = visible.filter(item => selected.has(item.definition.id)).length;
  const selectedWorks = works.filter(definition => selected.has(definition.id));
  const references = useMemo(() => new Map(selectedWorks.map(definition => [definition.id, definitionReferenceIds(definition)])), [selectedWorks]);
  const overwrittenSelected = candidates.filter(item => item.revision !== undefined && selected.has(item.definition.id)).length;
  const sameSelected = candidates.filter(item => item.same && selected.has(item.definition.id)).length;
  const readonlySelected = candidates.filter(item => item.readonly && selected.has(item.definition.id)).length;
  const selectedTags = new Set(selectedWorks.flatMap(definition => definition.tags ?? []));
  // FB-047：版本冲突。房主没点名时用「这份提案那版」，所以 adopt[id] 为空等同于选中带 forced 标记的那项。
  const conflictById = useMemo(() => new Map(conflicts.map(conflict => [conflict.id, conflict])), [conflicts]);
  const conflictSelected = conflicts.filter(conflict => selected.has(conflict.id)).length;
  const chosenVersion = (conflict: ImportConflict) => adopt[conflict.id]
    ?? conflict.options.find(option => option.key !== 'room')?.key
    ?? conflict.options[0]?.key ?? '';

  function toggle(id: string) {
    setPicked(previous => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }
  function pickVisible(select: boolean) {
    setPicked(previous => {
      const next = new Set(previous);
      for (const item of visible) { if (select) next.add(item.definition.id); else next.delete(item.definition.id); }
      return next;
    });
  }
  function submit() {
    const pack = pickPack(t('workshop.value_3.3'), selectedWorks, new Set(selectedWorks.map(definition => definition.id)));
    if (!pack) { close(); return; }
    confirm(pack.definitions, { total: pack.definitions.length, overwritten: overwrittenSelected, readonly: readonlySelected });
  }

  // FB-123：这一段说明（本次清单几项、从哪儿来、覆盖口径）不再摊在窗口里，收进标题后的问号。
  const pickerTip = helpText(intro ?? t('workshopx.9313', { p0: candidates.length, p1: packs.length, p2: packs.length === 1 ? t('workshopx.9314', { p0: packs[0] }) : packs.length > 4 ? t('workshopx.9315', { p0: packs.slice(0, 4).join('、') }) : t('workshopx.9314', { p0: packs.slice(0, 4).join('、') }) }), note === undefined && t('room.ui.text_1.5'));
  return <div className="import-lock-scrim"><div className="import-lock-panel import-pick-panel" role="dialog" aria-modal="true" aria-label={title}>
    <div className="section-heading"><h2>{title}<HelpTip text={pickerTip} /></h2><button className="icon-button" onClick={close} aria-label={closeLabel}><X size={16} /></button></div>
    <div className="import-pick-toolbar">
      <label className="search-box"><Search size={16} /><input placeholder={t('workshop.s157')} aria-label={t('workshop.s158')} value={query} onChange={event => setQuery(event.target.value)} /></label>
      <div className="tabs import-pick-tabs">{(['all', 'card', 'character', 'map', 'reserve', 'global'] as const).map(key => <button type="button" key={key} className={kind === key ? 'active' : ''} onClick={() => setKind(key)}>{key === 'all' ? t('workshop.value_4.4') : CONTENT_KIND_LABELS[key]}<span>{candidates.filter(item => key === 'all' || item.definition.kind === key).length}</span></button>)}</div>
      <div className="inline-actions import-pick-bulk">
        <button type="button" className="button secondary" disabled={!visible.length} onClick={() => pickVisible(true)}>{t('workshop.jsx.101')}</button>
        <button type="button" className="button secondary" disabled={!visibleChecked} onClick={() => pickVisible(false)}>{t('workshop.jsx.102')}</button>
      </div>
    </div>
    <ul className="import-pick-list" aria-label={t('workshop.s159')}>
      {visible.map(item => {
        const definition = item.definition;
        const checked = selected.has(definition.id);
        const forced = auto.has(definition.id);
        const by = forced ? selectedWorks
          .filter(candidate => candidate.id !== definition.id && references.get(candidate.id)?.includes(definition.id))
          .map(candidate => candidate.name) : [];
        return <li key={definition.id} className={`import-pick-row ${item.revision !== undefined ? 'is-overwrite' : ''} ${item.same ? 'is-same' : ''} ${forced ? 'is-forced' : ''}`}>
          {/* FB-045：行里只显示中文名与类型，内部 ID 收进悬停提示（同名同 ID 才能对上覆盖关系）。 */}
          <label title={t('workshopx.9262', { p0: definition.id })}>
            <input type="checkbox" checked={checked} disabled={forced} aria-label={t('workshopx.9288', { p0: definition.name })} onChange={() => toggle(definition.id)} />
            <span className="import-pick-name"><strong>{definition.name}</strong>
              {/* FB-047 返工（真人 2026-11-11 23:55）：「目标里已经有这件」分两种说法——一字不差那份勾了不改变任何东西，
                  同 ID 内容不同那份勾上才是覆盖；房间里覆盖的是房内正在用的版本，不是本机库里那份，所以措辞按 target 分。 */}
              {item.same && <em className="import-pick-badge is-same" title={target === 'room' ? t('room.ui.title_same_room') : t('room.ui.title_same_workshop')}>{target === 'room' ? t('room.ui.badge_same_room') : t('room.ui.badge_same_workshop')}</em>}
              {item.revision !== undefined && <em className="import-pick-badge is-overwrite" title={target === 'room' ? t('room.ui.title_overwrite_room', { p0: item.revision }) : t('workshopx.9263', { p0: item.revision })}>{target === 'room' ? t('room.ui.badge_overwrite_room', { p0: item.revision }) : t('workshop.jsxp.9', { p0: tp(item.revision) })}</em>}
              {item.readonly && <em className="import-pick-badge is-readonly" title={t('workshop.s160')}>{t('workshop.s134')}</em>}
            </span>
            <small>{contentWorkLabel(definition)}
              {/* 动态费用（真人 2026-11-19）：导入清单这份同样是局外视图，接了费用计算子图的卡写「不定」。 */}
              {definition.kind === 'card' && t('workshopx.9301', { p0: CARD_LABELS[definition.cardType], p1: definition.hyper ? ' · Hyper' : '', p2: definition.level, p3: tp(cardCostText(definition)) })}
              {` · r${definition.revision} · ${definition.author}`}
              {!!definition.tags?.length && <span className="tag-chips">{definition.tags.map(tag => <em key={tag} style={tagChipStyle(tag)}>#{tag}</em>)}</span>}
            </small>
            <small className="import-pick-from">{t('workshop.jsxp.10', { p0: tp(item.pack), p1: tp(inlineReservesOf(definition).length ? t('workshopx.9264', { p0: inlineReservesOf(definition).length }) : '') })}</small>
            {forced && <small className="import-pick-note">{t('workshop.jsxp.11', { p0: tp(by.slice(0, 2).join('、')), p1: tp(by.length > 2 ? '…' : ''), p2: tp(item.revision !== undefined ? t('workshop.s161') : '') })}</small>}
            {/* FB-047：一件作品一局只有一个生效版本；勾上后又与他人撞版时，这里给出明显的选择提示。 */}
            {checked && conflictById.has(definition.id) && (() => {
              const conflict = conflictById.get(definition.id)!;
              const chosen = chosenVersion(conflict);
              const loser = conflict.options.find(option => option.key !== chosen);
              const keepingRoom = chosen === 'room';
              return <span className="import-pick-conflict" role="group" aria-label={t('workshopx.9265', { p0: definition.name })}>
                <small className="import-pick-conflict-title">{t('workshop.jsxp.12', { p0: tp(conflict.options.length), p1: tp(loser ? t('workshop.s162') : '') })}</small>
                {conflict.options.map(option => <label className="checkbox-label" key={option.key} title={option.detail}>
                  <input type="radio" name={`adopt-${definition.id}`} checked={chosen === option.key}
                    onChange={() => onAdopt?.({ ...adopt, [definition.id]: option.key })} />
                  用这版：{option.label}{option.key === 'room' ? t('workshop.s163') : ''}
                </label>)}
                {!!loser && <label className="checkbox-label import-pick-both" title={t('workshopx.9266', { p0: loser.label })}>
                  <input type="checkbox" checked={adopt[`keep:${definition.id}`] === '1'}
                    onChange={event => onAdopt?.({ ...adopt, [`keep:${definition.id}`]: event.target.checked ? '1' : '' })} />
                  保留双方：把{keepingRoom ? t('workshop.s164') : t('workshop.s165')}另存副本加入房间（引用自动重映射）
                </label>}
                {keepingRoom && !adopt[`keep:${definition.id}`] && <small className="import-pick-note">{t('workshop.jsxp.13', { p0: tp(contentWorkLabel(definition)) })}</small>}
              </span>;
            })()}
          </label>
        </li>;
      })}
      {!visible.length && <li className="import-pick-empty">{t('room.ui.text_1.4')}</li>}
    </ul>
    <p className="subtle import-pick-summary" role="status">{summaryText({ selected: selected.size, overwrittenSelected, sameSelected, forced: auto.size, readonlySelected, conflicts: conflictSelected, target, keepingBoth: conflicts.filter(conflict => selected.has(conflict.id) && adopt[`keep:${conflict.id}`] === '1').length })}
      {!!selectedTags.size && <span className="import-pick-tags">本次导入会带来这些标签：{[...selectedTags].sort((a, b) => a.localeCompare(b, 'zh-CN')).slice(0, 16).map(tag => <em className="tag-chips" key={tag} style={tagChipStyle(tag)}>#{tag}</em>)}</span>}
    </p>
    <div className="inline-actions">
      <button type="button" className="button primary" disabled={!selected.size} onClick={submit}>{t('workshop.jsxp.14', { p0: tp(confirmLabel), p1: tp(selected.size) })}</button>
      <button type="button" className="button secondary" onClick={close}>{t('workshop.jsx.103')}</button>
    </div>
    {note !== undefined && <p className="subtle">{note}</p>}
  </div></div>;
}

function summaryText(counts: { selected: number; overwrittenSelected: number; sameSelected?: number; forced: number; readonlySelected: number; conflicts?: number; keepingBoth?: number; target?: 'workshop' | 'room' }) {
  if (!counts.selected) return t('workshop.value_5.4');
  const parts = [t('workshopx.9267', { p0: counts.selected })];
  if (counts.overwrittenSelected) parts.push(counts.target === 'room' ? t('room.ui.summary_overwrite_room', { p0: counts.overwrittenSelected }) : t('workshopx.9268', { p0: counts.overwrittenSelected }));
  if (counts.sameSelected) parts.push(counts.target === 'room' ? t('room.ui.summary_same_room', { p0: counts.sameSelected }) : t('room.ui.summary_same_workshop', { p0: counts.sameSelected }));
  if (counts.forced) parts.push(t('workshopx.9269', { p0: counts.forced }));
  if (counts.readonlySelected) parts.push(t('workshopx.9270', { p0: counts.readonlySelected }));
  if (counts.conflicts) parts.push(t('workshopx.9271', { p0: counts.conflicts }));
  if (counts.keepingBoth) parts.push(t('workshopx.9272', { p0: counts.keepingBoth }));
  return `${parts.join('，')}。`;
}

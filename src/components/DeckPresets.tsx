import { useMemo, useState } from 'react';
import { Check, Copy, Plus, Trash2, Wand2, X } from 'lucide-react';
import type { Catalog } from '../shared/types';
import { CARD_LABELS } from '../shared/labels';
// FB-109（真人 2026-11-25 01:21）：这一竖条的颜色与卡面同一份色相表（Hyper 一律橙）。
import { cardHueStyle } from '../shared/cardTypePalette';
import { t, tp } from '../shared/text';
// DEV-215（真人 2026-12-17）：预设编辑行信息行行首的类型字章（与卡面、选择窗口同一份图标表）。
import { CardTypeIcon } from './CardTypeIcon';
import { HelpTip } from './HelpTip';
// FB-088（真人 2026-11-23 10:41）：卡组预设的数据层（存储、上限、超额修剪）在 shared/deckPresets.ts，
// 这里只管「攒一份预设」这件事的界面：一份固定 10 张、从这台电脑的作品库（含只读导入的那些）里挑，
// 卡片能不能进、最多几份全部按作品上那一格「卡组携带上限」现算——与等待室构筑同一条判据（FB-090）。
import {
  DECK_PRESET_CARDS, DECK_PRESET_LIMIT, DECK_PRESET_NAME_LIMIT,
  loadDeckPresets, newDeckPresetId, saveDeckPresets, type DeckPreset,
} from '../shared/deckPresets';

/**
 * 卡组预设管理器。FB-088 点名「入口在工坊与首页都提供一个」，所以这份组件两边共用：
 * 打开就是一块面板（不是弹窗），列表 → 编辑（名字 ＋ 逐张加减）→ 保存，改动即时写回站点数据。
 */
export function DeckPresetManager({ catalog, notify, close }: { catalog: Catalog; notify: (message: string) => void; close: () => void }) {
  const [presets, setPresets] = useState<DeckPreset[]>(() => loadDeckPresets());
  const [draft, setDraft] = useState<DeckPreset>();
  // 候选与等待室构筑同源：非 Hyper、非起步卡（DEV-205：起步卡占独立起步槽）、携带上限 > 0
  // （上限 0 的那些只能靠效果进手，摆在这里点不动只会误导）。
  const pool = useMemo(() => Object.values(catalog.cards).filter(card => !card.hyper && !card.starter && card.maxCopies > 0), [catalog]);
  const limitOf = (id: string) => { const card = catalog.cards[id]; return card && !card.hyper && !card.starter ? card.maxCopies : 0; };
  const commit = (next: DeckPreset[]) => {
    if (!saveDeckPresets(next)) { notify(t('workshop.deck_presets_save_failed')); return false; }
    setPresets(next); return true;
  };
  const changeDraftCard = (id: string, amount: number) => {
    setDraft(current => {
      if (!current) return current;
      const cards = [...current.cards]; const index = cards.indexOf(id);
      if (amount < 0 && index >= 0) cards.splice(index, 1);
      if (amount > 0 && cards.length < DECK_PRESET_CARDS && cards.filter(card => card === id).length < limitOf(id)) cards.push(id);
      return { ...current, cards };
    });
  };
  const saveDraft = () => {
    if (!draft) return;
    const name = draft.name.trim().slice(0, DECK_PRESET_NAME_LIMIT) || t('workshop.deck_presets_default_name', { p0: tp(presets.length + 1) });
    const next = presets.some(preset => preset.id === draft.id)
      ? presets.map(preset => preset.id === draft.id ? { ...draft, name } : preset)
      : [...presets, { ...draft, name }].slice(0, DECK_PRESET_LIMIT);
    if (commit(next)) { setDraft(undefined); notify(t('workshop.deck_presets_saved', { p0: tp(name) })); }
  };

  if (draft) {
    // 预设里已经存着、但本机作品库里查不到的那几张（作品被删了、或换了一台电脑）单独列出来：
    // 不删也不会崩（套用时按房间目录现算，自动跳过），但总得让人看得出为什么凑不满 10 张。
    const stale = [...new Set(draft.cards.filter(id => !pool.some(card => card.id === id)))];
    return <section className="panel deck-preset-editor" aria-label={t('workshop.deck_presets')}>
      <div className="section-heading"><h2>{t('workshop.deck_presets_edit_title')}</h2><button type="button" className="icon-button" onClick={() => setDraft(undefined)} aria-label={t('workshop.deck_presets_back')}><X size={16} /></button></div>
      <label>{t('workshop.deck_presets_name')}<input value={draft.name} maxLength={DECK_PRESET_NAME_LIMIT} onChange={event => setDraft({ ...draft, name: event.target.value })} /></label>
      <div className="deck-heading"><h3>{t('workshop.deck_presets_cards')}</h3>{draft.cards.length > 0 && <button type="button" className="text-button" onClick={() => setDraft({ ...draft, cards: [] })}>{t('room.ui.jsx.30')}</button>}<span className={draft.cards.length === DECK_PRESET_CARDS ? 'good' : ''}>{t('workshop.deck_presets_of', { p0: tp(draft.cards.length), p1: tp(DECK_PRESET_CARDS) })}</span></div>
      {stale.length > 0 && <p className="subtle">{stale.map(id => catalog.cards[id]?.name ?? id).join('、')}{t('workshop.deck_presets_stale')}</p>}
      <div className="deck-list deck-preset-cards">{pool.map(card => { const count = draft.cards.filter(id => id === card.id).length; return <div key={card.id} className="deck-row"><span className={`card-type-dot type-${card.hyper ? 'hyper' : card.cardType}`} style={cardHueStyle(card)} /><div><strong>{card.name}</strong><small><CardTypeIcon card={card} />{t('room.ui.jsxp.16', { p0: tp(CARD_LABELS[card.cardType]), p1: tp(card.maxCopies) })}</small></div><button type="button" className="step-button" disabled={!count} onClick={() => changeDraftCard(card.id, -1)} aria-label={t('roomx.5271', { p0: card.name })}>−</button><span>{count}</span><button type="button" className="step-button" disabled={count >= card.maxCopies || draft.cards.length >= DECK_PRESET_CARDS} onClick={() => changeDraftCard(card.id, 1)} aria-label={t('roomx.5272', { p0: card.name })}>＋</button></div>; })}</div>
      {pool.length === 0 && <p className="subtle">{t('workshop.deck_presets_no_cards')}</p>}
      <div className="inline-actions deck-preset-actions">
        <button type="button" className="button primary" onClick={saveDraft}><Check size={16} />{t('workshop.deck_presets_save')}</button>
        <button type="button" className="button secondary" onClick={() => setDraft(undefined)}>{t('workshop.deck_presets_cancel')}</button>
      </div>
    </section>;
  }

  return <section className="panel deck-preset-list" aria-label={t('workshop.deck_presets')}>
    <div className="section-heading"><h2><Wand2 size={17} />{t('workshop.deck_presets')}<HelpTip text={t('workshop.deck_presets_intro')} /></h2><button type="button" className="icon-button" onClick={close} aria-label={t('workshop.deck_presets_close')}><X size={16} /></button></div>
    <div className="deck-preset-rows">{presets.map(preset => <div className="deck-preset-row" key={preset.id}>
      <div className="deck-preset-row-copy"><strong>{preset.name}</strong><small>{t('workshop.deck_presets_of', { p0: tp(preset.cards.length), p1: tp(DECK_PRESET_CARDS) })}</small><small className="deck-preset-cards-line">{preset.cards.map(id => catalog.cards[id]?.name ?? id).join('、') || t('workshop.deck_presets_cards_empty')}</small></div>
      <button type="button" className="button secondary" onClick={() => setDraft({ ...preset, cards: [...preset.cards] })}>{t('workshop.deck_presets_edit')}</button>
      <button type="button" className="button secondary" disabled={presets.length >= DECK_PRESET_LIMIT} title={presets.length >= DECK_PRESET_LIMIT ? t('workshop.deck_presets_full', { p0: tp(DECK_PRESET_LIMIT) }) : undefined} onClick={() => { const index = presets.findIndex(item => item.id === preset.id); const copy = { id: newDeckPresetId(), name: `${preset.name}${t('workshop.deck_presets_copy_suffix')}`.slice(0, DECK_PRESET_NAME_LIMIT), cards: [...preset.cards] }; commit([...presets.slice(0, index + 1), copy, ...presets.slice(index + 1)].slice(0, DECK_PRESET_LIMIT)); }}>{t('workshop.deck_presets_duplicate')}</button>
      <button type="button" className="text-button" onClick={() => { if (!confirm(t('workshop.deck_presets_delete_confirm', { p0: preset.name }))) return; commit(presets.filter(item => item.id !== preset.id)); }}><Trash2 size={13} />{t('workshop.deck_presets_delete')}</button>
    </div>)}</div>
    {presets.length === 0 && <p className="subtle">{t('workshop.deck_presets_empty')}</p>}
    <button type="button" className="button secondary wide" disabled={presets.length >= DECK_PRESET_LIMIT} title={presets.length >= DECK_PRESET_LIMIT ? t('workshop.deck_presets_full', { p0: tp(DECK_PRESET_LIMIT) }) : undefined} onClick={() => setDraft({ id: newDeckPresetId(), name: t('workshop.deck_presets_default_name', { p0: tp(presets.length + 1) }), cards: [] })}><Plus size={16} />{t('workshop.deck_presets_new')}</button>
  </section>;
}

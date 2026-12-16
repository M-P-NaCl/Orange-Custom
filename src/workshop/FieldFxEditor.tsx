import { t, tp } from '../shared/text';
import { HelpLabel, HelpTip } from '../components/HelpTip';
import { FIELD_FX_KIND_LABELS, FLASH_TONE_LABELS } from '../shared/labels';
import { FIELD_FX_KINDS, fieldFxUsesContent } from '../shared/fieldFx';
import { displayCodePoints } from '../shared/displayEffects';
import type { EffectFlashTone, FieldFx, FieldFxKind } from '../shared/types';

/** 展示文本的码点上限（与 `shared/content.ts` 那条校验同一把尺；输入框的 maxLength 给到 48 个
 *  UTF-16 单元，因为一个 emoji 占两个单元，卡到 24 反而写不进 24 个字）——与 DisplayEffectEditor 同一条。 */
const FIELD_FX_TEXT_LIMIT = 24, FIELD_FX_TEXT_INPUT_LIMIT = 48;

/**
 * FB-137（真人 2026-12-14「给全局效果增加场地特效」，`DEV-192`）：全局作品「**场地特效**」那一节控件。
 * FB-143：场地卡（`cardType:'field'`）也共用这一节控件（展开后生效，席位色解析为展开者席位色）。
 *
 * 只有 `kind:'global'` 或 `cardType:'field'` 的作品显示它（独立全局属性页、卡内全局页与场地卡属性页，
 * 判定在调用处 `Workshop.tsx`，与 `DisplayEffectEditor` 同一条分工——这份编辑器自己不看种类）。
 * 真人拍板的形态：**种类**（九件，先六件矢量再三件图文）× **配色**（七档全留，席位色解析为
 * 当前回合玩家的席位色）两层；图文三件再给「内容来源」单选与「展示文本」，控件与退让口径照
 * `DisplayEffectEditor` 那套（文本档留空→作品图像→作品名首字，对局里同一份现算）。
 * 「无（默认）」就是把整条 `fieldFx` 清掉——这一族数据里没有「不显示」也没有「静止」那两个取值。
 *
 * 换种类不动内容与配色：作者已经挑好的来源、那行文本和配色都留着（与展示节「换载体不动内容」同口径）。
 * 只读作品（FB-040 原作者保护）一律禁编辑，与 `MusicEditor`／`TagEditor`／`DisplayEffectEditor` 同一条。
 * 这一节**只写作品数据**：场地图层上那一帧是显示层现算的（`shared/fieldFx.ts` 出数据与几何、
 * `components/Board.tsx` 只画），不碰引擎、也不碰四个版本号。
 */
export function FieldFxEditor({ fieldFx, owner, imageOwner, readonly, change }: {
  fieldFx?: FieldFx;
  /** 单选按钮的 name 作用域（一件作品一个）：独立全局页与卡内全局页可能同时在 DOM 里，共用一个 name 会串台。 */
  owner: string;
  /**
   * 只有**卡内全局**那一页会传（与 `DisplayEffectEditor` 的 `imageOwner` 同一道理）：传进来就把
   * 「作品图像」那档改叫「主作品的图像」并写明来源，免得作者在这一页找一个根本不存在的上传入口；
   * 对局里那帧也是这么现算的（`withDisplayOwnerImage` 合成主作品那张图），两边同源。
   */
  imageOwner?: { name: string; hasImage: boolean };
  readonly?: boolean;
  change: (next: FieldFx | undefined) => void;
}) {
  const points = fieldFx?.text ? displayCodePoints(fieldFx.text) : [];
  return <section className="display-effect-editor field-fx-editor">
    <div className="section-heading"><h3>{t('workshop.fieldfx.section')}<HelpTip text={t('workshop.fieldfx.hint')} /></h3></div>
    <label>{t('workshop.fieldfx.kind')}
      <select value={fieldFx?.kind ?? ''} disabled={readonly} onChange={event => {
        const next = event.target.value as FieldFxKind | '';
        if (!next) { change(undefined); return; }
        // 换种类不动内容与配色：作者已经挑好的来源、那行文本和配色都留着。
        change({ kind: next, tone: fieldFx?.tone ?? 'seat', source: fieldFx?.source ?? 'image', ...(fieldFx?.source === 'text' && fieldFx.text ? { text: fieldFx.text } : {}) });
      }}>
        <option value="">{t('workshop.fieldfx.kind_off')}</option>
        {FIELD_FX_KINDS.map(kind => <option key={kind} value={kind}>{FIELD_FX_KIND_LABELS[kind]}</option>)}
      </select></label>
    {fieldFx && <label><HelpLabel label={t('workshop.fieldfx.tone')} tip={t('workshop.fieldfx.tone_hint')} />
      <select value={fieldFx.tone} disabled={readonly} onChange={event => change({ ...fieldFx, tone: event.target.value as EffectFlashTone })}>
        {(Object.entries(FLASH_TONE_LABELS) as [EffectFlashTone, string][]).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select></label>}
    {/* 内容来源与那行文本只对图文三件（图标飘落／图标上浮／横幅文本）有意义；其余六件是纯矢量画法，
        这一节整个不出现——作者不会为雨或雪找一个用不上的下拉。 */}
    {fieldFx && fieldFxUsesContent(fieldFx.kind) && <>
      <div className="display-source-choice" role="radiogroup" aria-label={t('workshop.display.source')}>
        <span className="display-source-caption">{t('workshop.display.source')}<HelpTip text={imageOwner ? (fieldFx.source === 'image' && imageOwner.hasImage ? t('workshop.fieldfx.inline_image_hint', { p0: imageOwner.name }) : fieldFx.source === 'image' ? t('workshop.fieldfx.inline_image_missing', { p0: imageOwner.name }) : undefined) : undefined} /></span>
        <label className="radio-label"><input type="radio" name={`fieldfx-source-${owner}`} checked={fieldFx.source === 'image'} disabled={readonly}
          onChange={() => change({ ...fieldFx, source: 'image', text: undefined })} />{imageOwner ? t('workshop.display.source_image_inline') : t('workshop.display.source_image')}</label>
        <label className="radio-label"><input type="radio" name={`fieldfx-source-${owner}`} checked={fieldFx.source === 'text'} disabled={readonly}
          onChange={() => change({ ...fieldFx, source: 'text' })} />{t('workshop.display.source_text')}</label>
      </div>
      {fieldFx.source === 'text' && <>
        <label><HelpLabel label={t('workshop.display.text')} tip={t('workshop.fieldfx.text_hint', { p0: tp(points.length), p1: tp(FIELD_FX_TEXT_LIMIT) })} /><input value={fieldFx.text ?? ''} maxLength={FIELD_FX_TEXT_INPUT_LIMIT} disabled={readonly}
          placeholder={t('workshop.display.text_placeholder')} onChange={event => change({ ...fieldFx, text: event.target.value || undefined })} /></label>
      </>}
      {fieldFx.source === 'text' && !fieldFx.text && <small className="subtle">{t('workshop.display.text_empty')}</small>}
    </>}
    <button type="button" className="text-button display-effect-reset" disabled={readonly || !fieldFx} onClick={() => change(undefined)}>{t('workshop.display.reset')}</button>
  </section>;
}

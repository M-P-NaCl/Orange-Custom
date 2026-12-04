import { useState, type ReactNode } from 'react';
import { CircleHelp } from 'lucide-react';

/**
 * DEV-146：完整移动端保留 title，并增加点击／键盘弹字；以下 DEV-140 记录中的「仅悬停」已由此覆盖。
 * 字段可访问名与静态说明／状态的区分保持不变。
 *
 * FB-123（真人 2026-11-30，`DEV-140`）：把「面板／表单标题下面那一长段小字说明」收进**标题之后的一颗问号**，
 * 只在鼠标悬停时显示。
 *
 * 三条口径当场圈定（逐条写在这里，免得下一波又被当成随意改动）：
 * ① **收的是静态说明**——词条写死的「这块怎么用」那一段；**状态与报错回显留在原地**（「当前生效…」「还差几项」
 *    「此刻生效」「空列表」与禁按钮的原因都是当场要读的，收进问号等于把人赶去悬停）；
 * ② **悬停走原生 `title`**，不做自制气泡：`Workshop.tsx` 的 `NumberField`、等待室「本局卡组张数／本局节奏」
 *    和 FB-106 那两处数字框本来就是这条路子，落点从此一个样；
 * ③ **不看长短一律收**，所以判定只看「这句是说明还是状态」，不按字数分档。
 *
 * 一段说明由几条词条拼起来时用 `helpText()` 以换行连（原生 `title` 认 `\n` 分行）；**句子本身一字不改**，
 * 词条字典、四个内部版本号、存档、协议与 `.ojpack` 都不动。
 *
 * `tabIndex` 与 `title` 是给键盘与读屏留的：这颗问号自己不带 `aria-label` 也不带 `role`——
 * 很多落点在 `<label>` 里面（字段名之后），多写一份可访问名会把那颗控件的 `getByLabel`／读屏名字一起改掉；
 * `title` 既能当它的悬停正文，也够 Chromium 把这个可聚焦元素自己念出来。原生 title 在触摸端
 * （手机访客页）本来就不显示——这一点已记进台账，要不要补「点按弹字」等 dev 表态。
 */
export function HelpTip({ text, className }: { text?: string; className?: string }) {
  const [expanded, setExpanded] = useState(false);
  if (!text) return null;
  const toggle = (event: React.MouseEvent | React.KeyboardEvent) => { event.preventDefault(); event.stopPropagation(); setExpanded(value => !value); };
  return <span className={className ? `help-tip ${className}` : 'help-tip'} title={text} tabIndex={0} onClick={toggle} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') toggle(event); if (event.key === 'Escape') setExpanded(false); }} onBlur={() => setExpanded(false)}>
    <CircleHelp size={12} aria-hidden="true" />
    {expanded && <span className="help-tip-popover" role="tooltip">{text}</span>}
  </span>;
}

/**
 * 字段名／标题与问号**同一行**的最小包装（真人 2026-11-30 复验：「目前有的问号在同一行有的问号会换行，应该统一成前者」）。
 *
 * 换行只发生在一个形状上：工坊那张表单里的 `<label>` 是 `display:flex; flex-direction:column`（字段名一行、控件一行），
 * 于是「裸文本 ＋ 作为兄弟节点的问号」被拆成两条 flex 项——问号掉到字段名下面一行。把两者包进这一颗行内块就好：
 * 字段名与问号同一行，控件照旧在下一行，版式与可访问名都不变（`label` 仍然整块包含那颗控件）。
 */
export function HelpLabel({ label, tip }: { label: ReactNode; tip?: string }) {
  return <span className="help-label">{label}<HelpTip text={tip} /></span>;
}

/** 把同一落点的几条说明按换行拼成一句悬停文本（空的那几条丢掉，只剩一条时不留换行）。 */
export function helpText(...parts: (string | undefined | false)[]): string {
  return parts.filter(Boolean).join('\n');
}

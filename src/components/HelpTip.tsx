import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { CircleHelp } from 'lucide-react';

/**
 * DEV-146：完整移动端保留 title，并增加点击／键盘弹字；以下 DEV-140 记录中的「仅悬停」已由此覆盖。
 * FB-129：点开的说明使用原生顶层 popover，越过滚动/裁切/变换容器及 dialog 的边界，按视口限宽并翻转。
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
 * `title` 同时作为原生悬停正文。触摸与键盘使用点按、Enter／Space 打开说明；Escape、点外或焦点离开关闭。
 * 弹出的正文通过 portal 移出 label，模态窗口内则挂到该 dialog 下，保留窗口内的可交互性。
 */
export function HelpTip({ text, className, label }: { text?: string; className?: string; label?: string }) {
  const [expanded, setExpanded] = useState(false);
  const anchor = useRef<HTMLSpanElement>(null);
  const popover = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const trigger = anchor.current, panel = popover.current;
    if (!expanded || !text || !trigger || !panel) return;
    panel.showPopover();
    const viewport = window.visualViewport;
    const place = () => {
      const edge = 8, gap = 6;
      const left = (viewport?.offsetLeft ?? 0) + edge, top = (viewport?.offsetTop ?? 0) + edge;
      const width = (viewport?.width ?? window.innerWidth) - 2 * edge;
      const height = (viewport?.height ?? window.innerHeight) - 2 * edge;
      panel.style.maxWidth = `${Math.max(0, width)}px`;
      panel.style.maxHeight = `${Math.max(0, height)}px`;
      const box = trigger.getBoundingClientRect(), size = panel.getBoundingClientRect();
      const below = box.bottom + gap;
      const preferred = below + size.height <= top + height ? below : box.top - gap - size.height;
      panel.style.left = `${Math.max(left, Math.min(box.right - size.width, left + width - size.width))}px`;
      panel.style.top = `${Math.max(top, Math.min(preferred, top + height - size.height))}px`;
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(trigger); observer.observe(panel);
    window.addEventListener('resize', place);
    document.addEventListener('scroll', place, true);
    viewport?.addEventListener('resize', place); viewport?.addEventListener('scroll', place);
    return () => {
      observer.disconnect(); window.removeEventListener('resize', place);
      document.removeEventListener('scroll', place, true);
      viewport?.removeEventListener('resize', place); viewport?.removeEventListener('scroll', place);
      if (panel.matches(':popover-open')) panel.hidePopover();
    };
  }, [expanded, text]);
  if (!text) return null;
  const toggle = (event: React.MouseEvent | React.KeyboardEvent) => { event.preventDefault(); event.stopPropagation(); setExpanded(value => !value); };
  return <span ref={anchor} className={className ? `help-tip ${className}` : 'help-tip'} title={text} role={label ? "button" : undefined} aria-label={label} tabIndex={0} onClick={toggle} onKeyDown={event => {
    if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) toggle(event);
    if (event.key === 'Escape' && expanded) { event.preventDefault(); event.stopPropagation(); setExpanded(false); }
  }} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget) && !popover.current?.contains(event.relatedTarget)) setExpanded(false); }}>
    {label ?? <CircleHelp size={12} aria-hidden="true" />}
    {expanded && createPortal(<span ref={popover} className="help-tip-popover" role="tooltip" popover="auto" tabIndex={0}
      onClick={event => event.stopPropagation()} onToggle={() => { if (!popover.current?.matches(':popover-open')) setExpanded(false); }}>{text}</span>,
    anchor.current?.closest('dialog') ?? document.body)}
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

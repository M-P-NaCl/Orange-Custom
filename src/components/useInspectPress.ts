import { useEffect, useRef } from 'react';
import type { DOMAttributes } from 'react';

/**
 * 长按（500ms）／右键／键盘 ContextMenu 开明细的那条通道。
 * DEV-247：`stopPropagation` 给「长按载体套在另一颗长按载体里」的场合（卡面里的主动效果一览行）——
 * 指针按下与右键都拦住冒泡，父级那份定时器／明细不会跟着开：否则两个 inspect 同在 500ms 触发，
 * 子级的明细会被父级的覆盖（右键那条同理）。不传照旧：兄弟节点之间互不影响。
 */
export function useInspectPress<T extends Element>(options?: { stopPropagation?: boolean }) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const point = useRef<{ x: number; y: number } | undefined>(undefined);
  const consumed = useRef(false);
  const cancel = () => clearTimeout(timer.current);
  useEffect(() => () => clearTimeout(timer.current), []);

  return (inspect?: () => void): DOMAttributes<T> => inspect ? {
    onPointerDown: event => {
      if (event.button !== 0 || !event.isPrimary) return;
      if (options?.stopPropagation) event.stopPropagation();
      cancel();
      consumed.current = false;
      point.current = { x: event.clientX, y: event.clientY };
      timer.current = setTimeout(() => { consumed.current = true; inspect(); }, 500);
    },
    onPointerMove: event => {
      const start = point.current;
      if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 8) cancel();
    },
    onPointerLeave: cancel,
    onPointerUp: cancel,
    onPointerCancel: cancel,
    onClickCapture: event => {
      if (!consumed.current) return;
      consumed.current = false;
      event.preventDefault();
      event.stopPropagation();
    },
    onContextMenu: event => { if (options?.stopPropagation) event.stopPropagation(); event.preventDefault(); cancel(); inspect(); },
    onKeyDown: event => {
      if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
        event.preventDefault();
        inspect();
      }
    },
  } : {};
}

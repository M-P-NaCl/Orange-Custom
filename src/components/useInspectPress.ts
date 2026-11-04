import { useEffect, useRef } from 'react';
import type { DOMAttributes } from 'react';

export function useInspectPress<T extends Element>() {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const point = useRef<{ x: number; y: number } | undefined>(undefined);
  const consumed = useRef(false);
  const cancel = () => clearTimeout(timer.current);
  useEffect(() => () => clearTimeout(timer.current), []);

  return (inspect?: () => void): DOMAttributes<T> => inspect ? {
    onPointerDown: event => {
      if (event.button !== 0 || !event.isPrimary) return;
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
    onContextMenu: event => { event.preventDefault(); cancel(); inspect(); },
    onKeyDown: event => {
      if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
        event.preventDefault();
        inspect();
      }
    },
  } : {};
}

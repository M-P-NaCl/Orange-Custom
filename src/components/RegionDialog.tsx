import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** Top layer keeps the board's stacking contexts from covering the controls. */
export function RegionDialog({ title, close, children }: { title: string; close?: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => { if (node.open) node.close(); };
  }, []);
  return createPortal(<dialog ref={dialog} className="region-modal" aria-label={title} onCancel={event => { event.preventDefault(); close?.(); }}>{children}</dialog>, document.body);
}

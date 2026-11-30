import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { t } from '../shared/text';
import { HelpTip } from './HelpTip';

export function RegionDialogHeader({ title, hint, close }: { title: string; hint?: string; close?: () => void }) {
  return <header className="region-dialog-header">
    <h3>{title}<HelpTip text={hint} /></h3>
    {close && <button type="button" className="button secondary region-dialog-close" onClick={close} aria-label={t('region.close')}>
      <X size={18} aria-hidden="true" /><span>{t('region.close')}</span>
    </button>}
  </header>;
}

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

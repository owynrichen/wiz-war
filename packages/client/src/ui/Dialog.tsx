import { useEffect, useId, useRef, type ReactNode } from 'react';
import { Panel } from './Panel';
import { play } from '../audio';

export interface DialogProps {
  open: boolean;
  /** Esc, the close action, or a click on the backdrop */
  onClose: () => void;
  title: ReactNode;
  children?: ReactNode;
  /** buttons along the bottom */
  actions?: ReactNode;
}

/**
 * A modal dialog on the native <dialog>: the rest of the page is inert (focus stays inside), Esc closes, and focus
 * goes back to where it was when it closes.
 */
export function Dialog({ open, onClose, title, children, actions }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const back = useRef<Element | null>(null);
  const titleId = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      back.current = document.activeElement;
      d.showModal();
      void play('ui-open');
    } else if (!open && d.open) {
      d.close();
      void play('ui-close');
    }
    if (!open && back.current instanceof HTMLElement) {
      back.current.focus();
      back.current = null;
    }
  }, [open]);
  return (
    <dialog
      ref={ref}
      className="ui-dialog"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      {open && (
        <Panel clasp>
          <h2 id={titleId} className="ui-heading">
            {title}
          </h2>
          {children}
          {actions && <div className="ui-dialog-actions">{actions}</div>}
        </Panel>
      )}
    </dialog>
  );
}

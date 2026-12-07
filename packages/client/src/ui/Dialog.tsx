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
  /** whether a tap outside the panel closes it (false while a form holds unsent work: Esc and the buttons still do) */
  backdropClose?: boolean;
}

/** Whether a point lies outside the element's box: only those are taps on the backdrop. */
function outside(el: Element | null | undefined, x: number, y: number) {
  if (!el) return true;
  const r = el.getBoundingClientRect();
  return x < r.left || x > r.right || y < r.top || y > r.bottom;
}

/**
 * A modal dialog on the native <dialog>: the rest of the page is inert (focus stays inside), Esc closes, and focus
 * goes back to where it was when it closes.
 */
export function Dialog({ open, onClose, title, children, actions, backdropClose = true }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const back = useRef<Element | null>(null);
  const titleId = useId();
  // a backdrop close needs the press to start on the backdrop too: a tap that removes or resizes something in the
  // panel (iOS then delivers its click where the panel was) never closes it (wiz-war-aku)
  const downOutside = useRef(false);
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
  // the visible height (Safari's toolbars, an on-screen keyboard) caps the dialog in ui.css
  useEffect(() => {
    const vv = window.visualViewport;
    const d = ref.current;
    if (!open || !vv || !d) return;
    const fit = () => d.style.setProperty('--ui-vvh', `${vv.height}px`);
    fit();
    vv.addEventListener('resize', fit);
    return () => vv.removeEventListener('resize', fit);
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
      onPointerDown={(e) => {
        downOutside.current = e.target === ref.current && outside(ref.current?.firstElementChild, e.clientX, e.clientY);
      }}
      onClick={(e) => {
        const fromBackdrop = downOutside.current;
        downOutside.current = false;
        if (!backdropClose || !fromBackdrop || e.target !== ref.current) return;
        if (outside(ref.current?.firstElementChild, e.clientX, e.clientY)) onClose();
      }}
    >
      {open && (
        <Panel clasp>
          <h2 id={titleId} className="ui-heading">
            {title}
          </h2>
          <div className="ui-dialog-body">{children}</div>
          {actions && <div className="ui-dialog-actions">{actions}</div>}
        </Panel>
      )}
    </dialog>
  );
}

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { IconButton } from './Button';
import { Panel } from './Panel';
import { t } from '../i18n';
import { play } from '../audio';

export interface ToastProps {
  tone?: 'info' | 'warn' | 'error';
  children: ReactNode;
  onDismiss?: () => void;
  /** dismiss by itself after this many milliseconds (errors stay until dismissed) */
  timeout?: number;
}

/** A short message on a small panel. Put it in a ToastRegion, which announces it. */
export function Toast({ tone = 'info', children, onDismiss, timeout }: ToastProps) {
  useEffect(() => void play(tone === 'error' ? 'ui-error' : 'ui-toast'), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!timeout || !onDismiss || tone === 'error') return;
    const h = setTimeout(onDismiss, timeout);
    return () => clearTimeout(h);
  }, [timeout, onDismiss, tone]);
  // a tap already on its way to whatever was under the toast goes there, not to the toast (wiz-war-wsd8)
  const [fresh, setFresh] = useState(true);
  useEffect(() => {
    const h = setTimeout(() => setFresh(false), 450);
    return () => clearTimeout(h);
  }, []);
  // swipe up to dismiss (the strip under the game's top bar); the lift may end off the toast
  const swipe = useRef(onDismiss);
  swipe.current = onDismiss;
  return (
    <Panel
      className="ui-toast"
      data-tone={tone}
      data-fresh={fresh || undefined}
      corners={false}
      role={tone === 'error' ? 'alert' : undefined}
      onPointerDown={(e) => swipeUp(e.clientY, () => swipe.current?.())}
    >
      <span className="ui-toast-icon" aria-hidden="true">
        {tone === 'error' ? '✕' : tone === 'warn' ? '!' : '✓'}
      </span>
      <span className="ui-toast-msg">{children}</span>
      {onDismiss && <IconButton label={t('ui.toast.dismiss')} icon="✕" onClick={onDismiss} />}
      {timeout && onDismiss && tone !== 'error' && <span className="ui-toast-timer" style={{ '--ui-toast-time': `${timeout}ms` } as CSSProperties} aria-hidden="true" />}
    </Panel>
  );
}

function swipeUp(y0: number, dismiss: () => void) {
  addEventListener(
    'pointerup',
    (u) => {
      if (y0 - u.clientY > 24) dismiss();
    },
    { once: true },
  );
}

/** Where toasts stack (bottom end corner); a polite live region. */
export function ToastRegion({ children, inline }: { children?: ReactNode; inline?: boolean }) {
  return (
    <div className={`ui-toasts${inline ? ' ui-inline' : ''}`} role="status" aria-live="polite" aria-label={t('ui.toast.region')}>
      {children}
    </div>
  );
}

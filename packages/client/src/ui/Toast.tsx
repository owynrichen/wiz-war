import { useEffect, type CSSProperties, type ReactNode } from 'react';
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
  return (
    <Panel className="ui-toast" data-tone={tone} corners={false} role={tone === 'error' ? 'alert' : undefined}>
      <span className="ui-toast-icon" aria-hidden="true">
        {tone === 'error' ? '✕' : tone === 'warn' ? '!' : '✓'}
      </span>
      <span className="ui-toast-msg">{children}</span>
      {onDismiss && <IconButton label={t('ui.toast.dismiss')} icon="✕" onClick={onDismiss} />}
      {timeout && onDismiss && tone !== 'error' && <span className="ui-toast-timer" style={{ '--ui-toast-time': `${timeout}ms` } as CSSProperties} aria-hidden="true" />}
    </Panel>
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

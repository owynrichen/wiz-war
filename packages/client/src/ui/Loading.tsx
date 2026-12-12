import { useEffect, useState } from 'react';
import { t } from '../i18n';

export interface LoadingProps {
  /** inline (in a row of text), panel (fills its region, centred) or overlay (over the 3D canvas) */
  variant?: 'inline' | 'panel' | 'overlay';
  /** the localized line under the rune; defaults to "Loading…" */
  label?: string;
  /** ms before anything shows, so fast loads don't flash */
  delay?: number;
  /** ms before it turns into an error with Retry (0: never) */
  timeout?: number;
  /** what Retry does; defaults to reloading the page */
  onRetry?: () => void;
}

/** Shared loading indicator (wiz-war-bnho): a turning emerald rune with sparkles, delayed and timing out to Retry. */
export function Loading({ variant = 'panel', label, delay = 150, timeout = 30000, onRetry }: LoadingProps) {
  const [phase, setPhase] = useState<'wait' | 'show' | 'late'>(delay > 0 ? 'wait' : 'show');
  useEffect(() => {
    const a = delay > 0 ? setTimeout(() => setPhase((p) => (p === 'wait' ? 'show' : p)), delay) : undefined;
    const b = timeout > 0 ? setTimeout(() => setPhase('late'), timeout) : undefined;
    return () => {
      clearTimeout(a);
      clearTimeout(b);
    };
  }, [delay, timeout]);
  const cls = `ui-loading ui-loading-${variant}`;
  if (phase === 'late')
    return (
      <div className={cls} role="alert" data-testid="loading-error">
        <span>{t('ui.loading.timeout')}</span>
        <button type="button" className="ui-btn" onClick={onRetry ?? (() => location.reload())}>
          {t('ui.loading.retry')}
        </button>
      </div>
    );
  return (
    <div className={cls} aria-busy="true" data-testid="loading" data-shown={phase === 'show' || undefined}>
      {phase === 'show' && (
        <>
          <svg className="ui-loading-rune" viewBox="-12 -12 24 24" aria-hidden="true">
            <circle r="9" />
            <path d="M0-6 5 3H-5Z M0 6V-9" />
            <circle className="ui-loading-spark" cx="9" cy="0" r="1.6" />
          </svg>
          <span role="status" aria-live="polite">
            {label ?? t('app.loading')}
          </span>
        </>
      )}
    </div>
  );
}

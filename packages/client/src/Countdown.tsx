import { t } from './i18n';
import { useEffect, useState } from 'react';

/** Seconds left until `deadline` (local ms), re-rendering every second. */
export function useSecondsLeft(deadline: number | null | undefined): number | null {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!deadline) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [deadline]);
  if (!deadline) return null;
  return Math.max(0, Math.ceil((deadline - now) / 1000));
}

export function formatClock(sec: number): string {
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

export function Countdown({ deadline, label }: { deadline: number | null | undefined; label?: string }) {
  const left = useSecondsLeft(deadline);
  if (left === null) return null;
  return (
    <span className={`clock ${left <= 10 ? 'urgent' : ''}`} title={label} aria-label={t('clock.aria', { label: label ?? t('clock.timeLeft'), n: left })}>
      ⏱ {formatClock(left)}
    </span>
  );
}

// The settings button and its O key; the menu itself (SettingsMenu.tsx) loads on first open, off the first screen.
import { lazy, Suspense, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { t } from './i18n';

const SettingsMenu = lazy(() => import('./SettingsMenu').then((m) => ({ default: m.SettingsMenu })));

/** The settings button (main menu and in game) and the O key that opens it. */
export function SettingsButton() {
  const [open, setOpen] = useState(false);
  // mounted from the first open on, so later opens and closes are instant
  const [used, setUsed] = useState(false);
  useEffect(() => {
    if (open) setUsed(true);
  }, [open]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || (el && (el.isContentEditable || /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)))) return;
      if (e.key === 'o' || e.key === 'O') {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <>
      <button className={`chip settings-link ${open ? 'on' : ''}`} aria-haspopup="dialog" title={t('settings.key')} onClick={() => setOpen(true)}>
        {t('settings.open')}
      </button>
      {/* on the body: the button may sit in a folded (inert) game panel */}
      {(open || used) &&
        createPortal(
          <Suspense fallback={null}>
            <SettingsMenu open={open} onClose={() => setOpen(false)} />
          </Suspense>,
          document.body,
        )}
    </>
  );
}

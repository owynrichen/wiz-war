// The settings button and its O key; the menu itself (SettingsMenu.tsx) loads on first open, off the first screen.
import { lazy, Suspense, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { t } from './i18n';
import { boundKey, keyIs } from './keymap';
import { Button } from './ui';

const SettingsMenu = lazy(() => import('./SettingsMenu').then((m) => ({ default: m.SettingsMenu })));

/** The settings button (main menu and in game) and the O key that opens it. */
/** `gem`: the painted gem button (main menu); otherwise a chip (game Menu panel). */
export function SettingsButton({ gem = false }: { gem?: boolean } = {}) {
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
      if (keyIs(e.key, 'settings')) {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <>
      {gem ? (
        <Button className="settings-link" data-tour="settings" aria-haspopup="dialog" title={t('settings.key', { shortcut: boundKey('settings') })} onClick={() => setOpen(true)}>
          {t('settings.open')}
        </Button>
      ) : (
        <button className={`chip settings-link ${open ? 'on' : ''}`} aria-haspopup="dialog" title={t('settings.key', { shortcut: boundKey('settings') })} onClick={() => setOpen(true)}>
          {t('settings.open')}
        </button>
      )}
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

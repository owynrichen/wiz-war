// The pass-and-play hand-off (specs/017-offline-play US4): between two players' decisions the whole screen is covered
// (an opaque modal: nothing of the last player's hand or the next one's shows) until the next player says they hold
// the device. Keyboard and screen readers: the dialog is modal, its button has focus, its text is announced.
import { useEffect, useRef } from 'react';
import { t } from '../i18n';
import { Button } from '../ui';
import type { HandOffRequest } from './hotseat';
import './offline.css';

export function HandOff({ request }: { request: HandOffRequest }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    return () => d?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="handoff"
      aria-labelledby="handoff-title"
      aria-describedby="handoff-body"
      // Esc doesn't skip the hand-off: only the next player's button ends it
      onCancel={(e) => e.preventDefault()}
    >
      <h2 id="handoff-title">{t('offline.handoff.title', { name: request.name })}</h2>
      <p id="handoff-body">{t('offline.handoff.body', { name: request.name })}</p>
      <Button className="primary" autoFocus onClick={request.confirm}>
        {t('offline.handoff.ready', { name: request.name })}
      </Button>
    </dialog>
  );
}

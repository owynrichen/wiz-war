// The 2D offer after a slow 3D board (wiz-war-iyf): App.tsx loads this on the first freeze or run of slow frames in a
// 3D game. If the "Try the 2D board?" dialog was never shown and the toast wasn't dismissed lately, a toast offers
// it; its button opens the dialog (App.tsx), without interrupting the turn.
import { useCallback, useEffect, useState } from 'react';
import type { SlowKind } from './diagnostics';
import { t } from './i18n';
import { count, uxEvent } from './telemetry';
import { Toast } from './ui';
import { HINT_KEY, markHintShown } from './viewHint';

export const OFFER_KEY = 'wizwar.viewHintOffer';
/** after the toast is dismissed (or times out), it waits this long */
export const OFFER_EVERY_MS = 3 * 86_400_000;

export interface OfferState {
  hint: string | null;
  /** when the toast was last dismissed (ms), from OFFER_KEY */
  last: number;
  now: number;
}

export const shouldOffer2D = (s: OfferState) => !s.hint && !(s.now - s.last < OFFER_EVERY_MS);

function stored(): OfferState {
  try {
    return { hint: localStorage.getItem(HINT_KEY), last: Number(localStorage.getItem(OFFER_KEY)) || 0, now: Date.now() };
  } catch {
    return { hint: null, last: 0, now: Date.now() };
  }
}

export default function SlowOffer({ kind, onDone }: { kind: SlowKind; onDone: (next: 'open' | 'used') => void }) {
  const [ok] = useState(() => shouldOffer2D(stored()));
  useEffect(() => {
    if (!ok) return onDone('used');
    count('wizwar.client.view_hint', 1, { 'wizwar.view_hint.action': 'offered', 'wizwar.view_hint.trigger': kind });
    uxEvent('wizwar.ux.viewHint', { 'wizwar.viewHint.action': 'offered', 'wizwar.viewHint.trigger': kind });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const dismiss = useCallback(() => {
    try {
      localStorage.setItem(OFFER_KEY, String(Date.now()));
    } catch {
      // private mode: it may be offered again
    }
    onDone('used');
    uxEvent('wizwar.ux.viewHint', { 'wizwar.viewHint.action': 'dismissed' });
  }, [onDone]);
  if (!ok) return null;
  return (
    <Toast tone="info" onDismiss={dismiss} timeout={30_000}>
      {t('viewHint.offer')}{' '}
      <button
        className="view-hint-offer"
        onClick={() => {
          markHintShown();
          onDone('open');
          count('wizwar.client.view_hint', 1, { 'wizwar.view_hint.action': 'shown', 'wizwar.view_hint.trigger': 'offer' });
          uxEvent('wizwar.ux.viewHint', { 'wizwar.viewHint.action': 'shown', 'wizwar.viewHint.trigger': 'offer' });
        }}
      >
        {t('viewHint.offerOpen')}
      </button>
    </Toast>
  );
}

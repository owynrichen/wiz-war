// The "selected card" moment (wiz-war-830.7.5.6.1.1): the card lifts out of the hand into a readable inspect
// position, with its action choices joined to it as one unit (never two competing layers). Read-only when the
// card can't be played now (a short reason instead of the actions).
import { CARD_DEFS } from '@wizwar/engine';
import { artFor, artUrl } from './gameArt';
import { useEffect, useRef, type ReactNode } from 'react';
import { CardFace, drawnCards } from './CardFace';
import { cardName, t } from './i18n';
import { Button, Panel } from './ui';

export function CardInspect({
  defId,
  reason,
  onCancel,
  children,
}: {
  defId: string;
  /** why the card can't be played now: the inspect is read-only */
  reason?: string;
  onCancel: () => void;
  /** the actions (Button elements; mark the default with data-primary) */
  children?: ReactNode;
}) {
  const box = useRef<HTMLElement>(null);
  const name = cardName(defId);
  // focus the default action (Enter takes it), else Cancel; Esc cancels (also handled game-wide)
  useEffect(() => {
    const el = box.current;
    (el?.querySelector<HTMLElement>('[data-primary]:not([disabled])') ?? el?.querySelector<HTMLElement>('.card-inspect-cancel'))?.focus({ preventScroll: true });
  }, [defId, reason]);
  const def = CARD_DEFS[defId];
  return (
    <section
      ref={box}
      className="card-inspect"
      data-mode={reason ? 'read' : 'actions'}
      aria-label={t('cardActions.label', { card: name })}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        onCancel();
      }}
    >
      <div className="card-inspect-card" aria-hidden="true">
        {drawnCards() ? <CardFace defId={defId} width={240} decorative /> : def && <img src={artUrl(artFor('card', defId)?.image ?? def.images[0], artFor('card', defId))} alt="" />}
      </div>
      <Panel glass corners={false} className="card-inspect-actions">
        <h3 className="card-inspect-title">{name}</h3>
        {reason ? (
          <p className="card-inspect-reason" role="status">
            {reason}
          </p>
        ) : (
          <div className="card-inspect-list" role="group" aria-label={t('cardActions.label', { card: name })}>
            {children}
          </div>
        )}
        <Button size="sm" className="card-inspect-cancel" onClick={onCancel}>
          {reason ? t('common.close') : t('common.cancel')}
        </Button>
        <span className="sr-only" aria-live="polite">
          {reason ? `${name}: ${reason}` : t('cardActions.label', { card: name })}
        </span>
      </Panel>
    </section>
  );
}

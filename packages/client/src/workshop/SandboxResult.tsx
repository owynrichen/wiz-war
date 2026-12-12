// "What your card did" (specs/016-workshop-improvements WS-1.1): the changes since the player's cast and the log
// lines it wrote, updated as counters and the opponent answer, until the turn after. Lazy: loaded on the first cast.
import type { GameState } from '@wizwar/engine';
import { useMemo } from 'react';
import { cardName, engineText, objectName, registerMessages, t } from '../i18n';
import { IconButton, Panel } from '../ui';
import { eventsSince, resultLines, type ResultLine, type Snapshot } from './castResult';
import enSandbox from '../../../../data/locales/en.sandbox.json';

registerMessages(enSandbox as Record<string, string>);

const ON_KINDS = ['square', 'edge', 'none', 'creature', 'object', 'spell', 'self'];
const lineText = (l: ResultLine) => {
  const p: Record<string, unknown> = { ...l.params };
  if (typeof p.card === 'string') p.card = cardName(p.card);
  if (typeof p.onKind === 'string') p.on = t(`workshop.result.on.${ON_KINDS.includes(p.onKind) ? p.onKind : 'other'}`);
  if (typeof p.kind === 'string') p.kind = l.key.startsWith('workshop.result.edge') ? t(`edge.${p.kind}`) : objectName(p.kind);
  return t(l.key, p);
};

export default function SandboxResult({ at, now, version, onClose }: { at: Snapshot; now: GameState; version: number; onClose: () => void }) {
  const name = (pid: string) => now.players.find((p) => p.id === pid)?.name ?? pid;
  // frozen when the caster's turn ends: the opponent's own turn is not the card's doing (counters come before)
  const done = now.turn.number !== at.turn;
  const { lines, events } = useMemo(() => ({ lines: resultLines(at.state, now, name), events: eventsSince(now, at.seq) }), [version, done]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Panel as="aside" glass corners={false} className="sandbox-result" aria-labelledby="sandbox-result-title">
      <div className="sandbox-result-head">
        <h2 id="sandbox-result-title">{t('workshop.result.title', { card: cardName(at.defId) })}</h2>
        <IconButton size="md" label={t('workshop.result.close')} icon="×" onClick={onClose} />
      </div>
      <div aria-live="polite">
        {lines.length ? (
          <ul className="sandbox-result-lines">
            {lines.map((l, i) => (
              <li key={i}>{lineText(l)}</li>
            ))}
          </ul>
        ) : (
          <p className="muted">{t('workshop.result.nothing')}</p>
        )}
      </div>
      {events.length > 0 && (
        <details className="sandbox-result-log">
          <summary>{t('workshop.result.log', { n: events.length })}</summary>
          <ol>
            {events.map((e) => (
              <li key={e.seq}>{engineText(e)}</li>
            ))}
          </ol>
        </details>
      )}
    </Panel>
  );
}

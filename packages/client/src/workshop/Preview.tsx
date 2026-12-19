// The Workshop's preview (specs/020-workshop-redesign WR-5): the card, with a small Card · 2D · 3D picker and a Play
// icon button for the effect, status and notes under it. Its own lazy chunk (with the 2D board; the 3D stage is a lazy
// chunk of its own), so the screen's chunk stays in its budget.
import { fxColorHex, packUsesExpansions, powerWarning, type CustomCard, type CustomIssue, type GameEvent, type Target } from '@wizwar/engine';
import { Component, lazy, Suspense, useMemo, useState, type ReactNode } from 'react';
import { Board } from '../Board';
import { CardFace } from '../CardFace';
import { formatList, registerMessages, t } from '../i18n';
import { CROP, sampleView } from '../libraryFx2d';
import { SCHOOL_FX } from '../spellFxData';
import { IconButton, Loading, Panel } from '../ui';
import { usePhone } from '../usePhone';
import { webglAvailable } from '../viewMode';
import { plain } from './cardEdit';
import { generatedText } from './customCards';
import { issueText } from './issueText';
import { Choice } from './workshopControls';
import enFx from '../../../../data/locales/en.fx.json';

registerMessages(enFx as Record<string, string>);

class Boundary extends Component<{ onError: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onError();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

const FxStage3D = lazy(() => import('./FxStage3D'));
const calm = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
type Mode = 'card' | '2d' | '3d';

export default function Preview({ card, issues, version }: { card: CustomCard; issues: CustomIssue[]; version: number }) {
  const phone = usePhone();
  const text = card.text.trim() ? card.text : plain(generatedText(card));
  const power = card.behavior.kind === 'blocks' ? powerWarning(card.behavior) : null;
  // the steps' expansions, and the Relic trait, creature attacks and random or flash energy
  const needs = packUsesExpansions({ cards: [card] });
  const hasFx = card.type !== 'energy';
  // 3D only where WebGL works and motion is welcome (the 2D board plays the same effect still)
  const can3d = useMemo(() => webglAvailable() && !calm(), []);
  const [broken, setBroken] = useState(false);
  const modes: Mode[] = !hasFx ? ['card'] : can3d && !broken ? ['card', '2d', '3d'] : ['card', '2d'];
  const [picked, setMode] = useState<Mode>('card');
  const mode = modes.includes(picked) ? picked : hasFx ? '2d' : 'card';
  const [seq, setSeq] = useState(0);
  const color = fxColorHex(card.fx?.color, (s) => SCHOOL_FX[s]) ?? SCHOOL_FX[card.look.school] ?? SCHOOL_FX['White Cantrip'];
  const base = useMemo(() => sampleView(), []);
  const target: Target = { kind: 'wizard', playerId: 'p1' };
  const ev: GameEvent | null = seq ? { seq, turn: 1, type: 'cast', playerId: 'p0', text: '', data: { defId: card.id, target } } : null;
  const view = useMemo(() => ({ ...base, log: ev ? [ev] : [] }), [base, seq]); // eslint-disable-line react-hooks/exhaustive-deps
  const none = useMemo(() => new Set<string>(), []);
  const names: Record<Mode, string> = { card: t('fx.preview.card'), '2d': t('fx.preview.2d'), '3d': t('fx.preview.3d') };
  return (
    <Panel as="section" className="workshop-preview" aria-labelledby="workshop-preview-title">
      <h2 id="workshop-preview-title">{t('workshop.preview')}</h2>
      {mode === 'card' ? (
        <>
          <CardFace defId={card.id} width={phone ? 260 : 300} version={version} />
          <p className="vh" dir="auto">
            {text}
          </p>
        </>
      ) : (
        <figure className="workshop-fx-preview">
          {mode === '3d' ? (
            <Boundary onError={() => setBroken(true)}>
              <Suspense fallback={<Loading variant="inline" />}>
                <FxStage3D cardId={card.id} seq={seq} />
              </Suspense>
            </Boundary>
          ) : (
            <Board view={view} highlights={none} moveSquares={none} onTarget={() => {}} me="p0" crop={CROP} />
          )}
          <figcaption className="small">
            <span className="workshop-swatch-chip" style={{ background: color }} aria-hidden="true" /> {t('fx.preview.caption')}
          </figcaption>
        </figure>
      )}
      {hasFx && (
        <div className="wr-pvtools">
          <Choice label={t('fx.preview.as')} value={mode} options={modes} name={(m) => names[m]} onChange={setMode} small />
          <IconButton
            icon="▶"
            label={t('fx.preview.play')}
            onClick={() => {
              if (mode === 'card') setMode('2d');
              setSeq((n) => n + 1);
            }}
          />
        </div>
      )}
      <div role="status" aria-live="polite" className="workshop-issues">
        {issues.length ? (
          <ul>
            {issues.map((i) => (
              <li key={`${i.field}:${i.key}`}>{issueText(i)}</li>
            ))}
          </ul>
        ) : (
          <p className="wr-badge ok">{t('workshop.valid')}</p>
        )}
      </div>
      {power && (
        <p className="workshop-power" role="note">
          {t(`workshop.power.${power.level}`, { score: power.score })}
        </p>
      )}
      {needs.length > 0 && (
        <p className="workshop-power" role="note">
          {t('workshop.needsExpansion', { list: formatList(needs.map((e) => t(`expansion.${e}`))) })}
        </p>
      )}
    </Panel>
  );
}

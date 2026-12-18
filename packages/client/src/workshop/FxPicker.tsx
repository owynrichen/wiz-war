// "In play" (specs/016-workshop-improvements WS-3): the author picks the card's spell effect, its colour (the school's,
// a palette colour, or any colour with warnings), and its cast and impact sounds, and plays it on a small board.
// A lazy chunk with its own text (en.fx.json), so the Workshop's chunk stays in its budget.
import {
  ALL_CARDS,
  CAST_SOUNDS,
  FX_KINDS,
  FX_MARKERS,
  FX_PALETTE,
  fxColorHex,
  fxLeaves,
  IMPACT_SOUNDS,
  PALETTE_IDS,
  type CardFx,
  type CustomCard,
  type FxColor,
  type FxKind,
  type GameEvent,
  type Target,
} from '@wizwar/engine';
import { Component, lazy, type ReactNode, Suspense, useId, useMemo, useState } from 'react';
import { play } from '../audio';
import { Board } from '../Board';
import { cardName, registerMessages, t } from '../i18n';
import { paintingUrl } from '../cardRender';
import { CROP, sampleView } from '../libraryFx2d';
import { SCHOOL_FX } from '../spellFxData';
import { webglAvailable } from '../viewMode';
import { Button, IconButton } from '../ui';
import { Choice } from './workshopControls';
import { artName, colorWarnings, ILLUSTRATIONS_BY_EFFECT } from './fxChoices';

export { artName };
import enFx from '../../../../data/locales/en.fx.json';

registerMessages(enFx as Record<string, string>);

const TARGETED: FxKind[] = ['projectile-bolt', 'projectile-orb', 'projectile-darts', 'beam', 'drain'];
type ColorChoice = 'school' | `tint:${string}` | 'custom';

/** The fx without empty choices: a card with nothing chosen has no `fx` at all (and stays interpreter-4 friendly). */
function tidy(fx: CardFx): CardFx | undefined {
  const out = Object.fromEntries(Object.entries(fx).filter(([, v]) => v !== undefined)) as CardFx;
  return Object.keys(out).length ? out : undefined;
}

export default function FxPicker({ card, onChange }: { card: CustomCard; onChange: (fx: CardFx | undefined) => void }) {
  const id = useId();
  const fx = card.fx ?? {};
  const set = (patch: Partial<CardFx>) => onChange(tidy({ ...fx, ...patch }));
  const leaves = fxLeaves(card);
  const color = fx.color;
  const choice: ColorChoice = !color || 'school' in color ? 'school' : 'tint' in color ? `tint:${color.tint}` : 'custom';
  const [custom, setCustom] = useState(color && 'custom' in color ? color.custom : FX_PALETTE.sky);
  const warnings = choice === 'custom' ? colorWarnings(custom) : [];
  const setColor = (c: FxColor | undefined) => set({ color: c });
  const colorName = choice === 'school' ? t('fx.color.school', { school: t(`school.${card.look.school}`) }) : choice === 'custom' ? t('fx.color.custom') : t(`fx.palette.${choice.slice(5)}`);
  const swatch = (c: ColorChoice) => (
    <span
      className="wr-swatch"
      style={{
        background:
          c === 'school' ? SCHOOL_FX[card.look.school] : c === 'custom' ? 'conic-gradient(red, yellow, lime, cyan, blue, magenta, red)' : FX_PALETTE[c.slice(5) as (typeof PALETTE_IDS)[number]],
      }}
    />
  );
  const effects = ['default', ...FX_KINDS] as const;
  const colors: ColorChoice[] = ['school', ...PALETTE_IDS.map((p): ColorChoice => `tint:${p}`), 'custom'];
  return (
    <div role="group" aria-label={t('fx.title')} className="workshop-fx">
      <p className="muted small">{t('fx.help')}</p>

      <div className="workshop-field">
        <span className="wr-lbl" aria-hidden="true">
          {t('fx.effect')}
        </span>
        <Choice
          variant="chips"
          label={t('fx.effect')}
          value={fx.effect ?? 'default'}
          options={effects}
          disabled={(k) => k !== 'default' && TARGETED.includes(k) && !leaves.targeted}
          name={(k) => (k === 'default' ? t(card.clonedFrom ? 'fx.effect.base' : 'fx.effect.default', { card: card.clonedFrom ? cardName(card.clonedFrom) : '' }) : t(`fx.effect.${k}`))}
          onChange={(k) => set({ effect: k === 'default' ? undefined : k })}
        />
      </div>

      <div className="workshop-field">
        <span className="wr-lbl" aria-hidden="true">
          {t('fx.color')}
        </span>
        <Choice
          variant="swatches"
          label={t('fx.color')}
          value={choice}
          options={colors}
          describe={(c) => (c === 'school' ? t('fx.color.school', { school: t(`school.${card.look.school}`) }) : c === 'custom' ? t('fx.color.custom') : t(`fx.palette.${c.slice(5)}`))}
          name={swatch}
          onChange={(c) => setColor(c === 'school' ? undefined : c === 'custom' ? { custom } : { tint: c.slice(5) as (typeof PALETTE_IDS)[number] })}
        />
        <small className="muted" aria-live="polite">
          {colorName}
        </small>
        {choice === 'custom' && (
          <div className="workshop-fx-custom">
            <label htmlFor={`${id}-custom`}>{t('fx.color.pick')}</label>
            <input
              id={`${id}-custom`}
              type="color"
              value={custom}
              aria-describedby={warnings.length ? `${id}-warn` : undefined}
              onChange={(e) => {
                setCustom(e.target.value);
                setColor({ custom: e.target.value });
              }}
            />
            <code dir="ltr">{custom}</code>
          </div>
        )}
        {warnings.length > 0 && (
          <p id={`${id}-warn`} className="workshop-warning" role="status">
            {warnings.map((w) => t(`fx.warn.${w}`)).join(' ')}
          </p>
        )}
      </div>

      {
        <details className="wr-adv">
          <summary>{leaves.object || leaves.hex || leaves.global ? t('fx.advanced') : t('fx.sounds')}</summary>
          {(leaves.object || leaves.hex || leaves.global) && (
            <div className="workshop-fx-group">
              <div className="workshop-field">
                <label htmlFor={`${id}-marker`}>{t(leaves.global && !leaves.object && !leaves.hex ? 'fx.marker.global' : 'fx.marker')}</label>
                <select id={`${id}-marker`} value={fx.marker ?? ''} onChange={(e) => set({ marker: (e.target.value || undefined) as CardFx['marker'] })}>
                  <option value="">{t('fx.marker.default')}</option>
                  {FX_MARKERS.filter((m) => m !== 'default').map((m) => (
                    <option key={m} value={m}>
                      {t(`fx.marker.${m}`)}
                    </option>
                  ))}
                </select>
              </div>
              {leaves.global && (
                <div className="workshop-field">
                  <label htmlFor={`${id}-wash`}>{t('fx.wash')}</label>
                  <select
                    id={`${id}-wash`}
                    value={fx.wash && 'tint' in fx.wash ? fx.wash.tint : ''}
                    onChange={(e) => set({ wash: e.target.value ? { tint: e.target.value as (typeof PALETTE_IDS)[number] } : undefined })}
                  >
                    <option value="">{t('fx.wash.default')}</option>
                    {PALETTE_IDS.map((p) => (
                      <option key={p} value={p}>
                        {t(`fx.palette.${p}`)}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}
          <div className="workshop-fx-group">
            <SoundChoice
              label={t('fx.sound.cast')}
              value={fx.castSound}
              options={CAST_SOUNDS}
              defaultLabel={t('fx.sound.castDefault')}
              onChange={(v) => set({ castSound: v as CardFx['castSound'] })}
            />
            <SoundChoice
              label={t('fx.sound.impact')}
              value={fx.impactSound}
              options={IMPACT_SOUNDS}
              defaultLabel={t('fx.sound.impactDefault')}
              onChange={(v) => set({ impactSound: v as CardFx['impactSound'] })}
            />
          </div>
        </details>
      }
    </div>
  );
}

function SoundChoice({
  label,
  value,
  options,
  defaultLabel,
  onChange,
}: {
  label: string;
  value?: string;
  options: readonly string[];
  defaultLabel: string;
  onChange: (v: string | undefined) => void;
}) {
  const id = useId();
  return (
    <div className="workshop-field workshop-fx-sound">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value ?? ''} onChange={(e) => onChange(e.target.value || undefined)}>
        <option value="">{defaultLabel}</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {t(`fx.sound.${o}`)}
          </option>
        ))}
      </select>
      <IconButton icon="▶" label={t('fx.sound.play', { sound: label })} disabled={!value || value === 'none'} onClick={() => value && void play(value)} />
    </div>
  );
}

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

/** The card cast on a small board, from one wizard at the other (again at each press). */
export function FxPreview({ card }: { card: CustomCard; version?: number }) {
  const color = fxColorHex(card.fx?.color, (s) => SCHOOL_FX[s]) ?? SCHOOL_FX[card.look.school] ?? SCHOOL_FX['White Cantrip'];
  const base = useMemo(() => sampleView(), []);
  const [seq, setSeq] = useState(0);
  const target: Target = { kind: 'wizard', playerId: 'p1' };
  const ev: GameEvent | null = seq ? { seq, turn: 1, type: 'cast', playerId: 'p0', text: '', data: { defId: card.id, target } } : null;
  const view = useMemo(() => ({ ...base, log: ev ? [ev] : [] }), [base, seq]); // eslint-disable-line react-hooks/exhaustive-deps
  const none = useMemo(() => new Set<string>(), []);
  // 3D only where WebGL works and motion is welcome (the 2D board plays the same effect still)
  const can3d = useMemo(() => webglAvailable() && !calm(), []);
  const [on3d, setOn3d] = useState(false);
  const [broken, setBroken] = useState(false);
  const show3d = can3d && on3d && !broken;
  return (
    <figure className="workshop-fx-preview">
      {show3d ? (
        <Boundary onError={() => setBroken(true)}>
          <Suspense fallback={null}>
            <FxStage3D cardId={card.id} seq={seq} />
          </Suspense>
        </Boundary>
      ) : (
        <Board view={view} highlights={none} moveSquares={none} onTarget={() => {}} me="p0" crop={CROP} />
      )}
      <figcaption className="small">
        <span className="workshop-swatch-chip" style={{ background: color }} aria-hidden="true" /> {t('fx.preview.caption')}
      </figcaption>
      <Button size="sm" onClick={() => setSeq((n) => n + 1)}>
        {t('fx.preview.play')}
      </Button>
      {can3d && !broken && (
        <Button size="sm" aria-pressed={on3d} onClick={() => setOn3d((v) => !v)}>
          {t('fx.preview.view3d')}
        </Button>
      )}
    </figure>
  );
}

/** Every painting a card may use, as thumbnails: filtered by the chosen effect's ("Suggested"), then each effect's, then the rest. */
export function ArtPicker({ card, onChange }: { card: CustomCard; onChange: (key: string) => void }) {
  const groups = useMemo(() => {
    // the base cards' paintings and the generic ones painted for the effects
    const all = [...new Set([...ALL_CARDS.map((c) => c.illustration), ...Object.values(ILLUSTRATIONS_BY_EFFECT).flat()])];
    const used = new Set<string>();
    const take = (keys: string[]) => keys.filter((k) => all.includes(k) && !used.has(k) && used.add(k));
    const chosen = card.fx?.effect && card.fx.effect !== 'none' ? card.fx.effect : null;
    const out: { id: string; label: string; keys: string[] }[] = [];
    if (chosen) out.push({ id: 'suggested', label: t('fx.art.suggestedFor', { effect: t(`fx.effect.${chosen}`) }), keys: take(ILLUSTRATIONS_BY_EFFECT[chosen]) });
    for (const [k, keys] of Object.entries(ILLUSTRATIONS_BY_EFFECT)) if (k !== chosen) out.push({ id: k, label: t(`fx.effect.${k}`), keys: take(keys) });
    out.push({ id: 'other', label: t('fx.art.other'), keys: take(all) });
    return out.filter((g) => g.keys.length);
  }, [card.fx?.effect]);
  const current = card.look.illustration;
  const [picked, setPicked] = useState<string | null>(null);
  const filter = picked && (picked === 'all' || groups.some((g) => g.id === picked)) ? picked : (groups.find((g) => g.keys.includes(current)) ?? groups[0]).id;
  const shown = filter === 'all' ? groups.flatMap((g) => g.keys) : (groups.find((g) => g.id === filter)?.keys ?? []);
  // a chosen painting always shows, even when its group is not the one being browsed
  const keys = shown.includes(current) ? shown : [current, ...shown];
  const ids = [...groups.map((g) => g.id), 'all'];
  return (
    <div className="wr-art">
      <Choice
        variant="chips"
        label={t('fx.art.filter')}
        value={filter}
        options={ids}
        name={(id) => (id === 'all' ? t('fx.art.all') : (groups.find((g) => g.id === id)?.label ?? id))}
        onChange={setPicked}
      />
      <Choice
        variant="grid"
        label={t('workshop.field.illustration')}
        value={current}
        options={keys}
        describe={artName}
        name={(k) => {
          const url = paintingUrl(k);
          return url ? <img src={url} alt="" loading="lazy" decoding="async" /> : artName(k);
        }}
        onChange={onChange}
      />
      <small className="muted" aria-live="polite">
        {artName(current)}
      </small>
    </div>
  );
}

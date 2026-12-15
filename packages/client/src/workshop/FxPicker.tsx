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
import { cardName, hasKey, registerMessages, t } from '../i18n';
import { CROP, sampleView } from '../libraryFx2d';
import { SCHOOL_FX } from '../spellFxData';
import { webglAvailable } from '../viewMode';
import { Button } from '../ui';
import { colorWarnings, ILLUSTRATIONS_BY_EFFECT } from './fxChoices';
import enFx from '../../../../data/locales/en.fx.json';

registerMessages(enFx as Record<string, string>);

/** A painting's name: the first card that shows it, in the reader's language. */
export const artName = (key: string) => {
  const d = ALL_CARDS.find((c) => c.illustration === key);
  // a generic painting no card shows (wiz-war-1ve4.1) has its own name
  return d ? cardName(d.id) : hasKey(`fx.art.${key}`) ? t(`fx.art.${key}`) : key;
};

const TARGETED: FxKind[] = ['projectile-bolt', 'projectile-orb', 'projectile-darts', 'beam', 'drain'];
type ColorChoice = 'school' | `tint:${string}` | 'custom';

/** The fx without empty choices: a card with nothing chosen has no `fx` at all (and stays interpreter-4 friendly). */
function tidy(fx: CardFx): CardFx | undefined {
  const out = Object.fromEntries(Object.entries(fx).filter(([, v]) => v !== undefined)) as CardFx;
  return Object.keys(out).length ? out : undefined;
}

export default function FxPicker({ card, onChange, onSuggestArt }: { card: CustomCard; onChange: (fx: CardFx | undefined) => void; onSuggestArt: (key: string) => void }) {
  const id = useId();
  const fx = card.fx ?? {};
  const set = (patch: Partial<CardFx>) => onChange(tidy({ ...fx, ...patch }));
  const leaves = fxLeaves(card);
  const color = fx.color;
  const choice: ColorChoice = !color || 'school' in color ? 'school' : 'tint' in color ? `tint:${color.tint}` : 'custom';
  const [custom, setCustom] = useState(color && 'custom' in color ? color.custom : FX_PALETTE.sky);
  const warnings = choice === 'custom' ? colorWarnings(custom) : [];
  const setColor = (c: FxColor | undefined) => set({ color: c });
  const art = fx.effect && fx.effect !== 'none' ? ILLUSTRATIONS_BY_EFFECT[fx.effect] : [];
  return (
    <fieldset className="workshop-fx">
      <legend>{t('fx.title')}</legend>
      <p className="muted small">{t('fx.help')}</p>

      <fieldset className="workshop-fx-group">
        <legend>{t('fx.effect')}</legend>
        <div className="workshop-fx-options" role="radiogroup" aria-label={t('fx.effect')}>
          <label>
            <input type="radio" name={`${id}-effect`} checked={!fx.effect} onChange={() => set({ effect: undefined })} />{' '}
            {t(card.clonedFrom ? 'fx.effect.base' : 'fx.effect.default', { card: card.clonedFrom ? cardName(card.clonedFrom) : '' })}
          </label>
          {FX_KINDS.map((k) => {
            const off = TARGETED.includes(k) && !leaves.targeted;
            return (
              <label key={k} className={off ? 'muted' : undefined}>
                <input type="radio" name={`${id}-effect`} checked={fx.effect === k} disabled={off} onChange={() => set({ effect: k })} /> {t(`fx.effect.${k}`)}
              </label>
            );
          })}
        </div>
        {art.length > 0 && (
          <div className="workshop-fx-suggest">
            <span className="small">{t('fx.art.suggested')}</span>
            {art.map((key) => (
              <Button key={key} size="sm" pressed={card.look.illustration === key} onClick={() => onSuggestArt(key)}>
                {t('fx.art.use', { name: artName(key) })}
              </Button>
            ))}
          </div>
        )}
      </fieldset>

      <fieldset className="workshop-fx-group">
        <legend>{t('fx.color')}</legend>
        <div className="workshop-fx-swatches" role="radiogroup" aria-label={t('fx.color')}>
          <label className="workshop-swatch">
            <input type="radio" name={`${id}-color`} checked={choice === 'school'} onChange={() => setColor(undefined)} />
            <span className="workshop-swatch-chip" style={{ background: SCHOOL_FX[card.look.school] }} aria-hidden="true" />
            {t('fx.color.school', { school: t(`school.${card.look.school}`) })}
          </label>
          {PALETTE_IDS.map((p) => (
            <label key={p} className="workshop-swatch">
              <input type="radio" name={`${id}-color`} checked={choice === `tint:${p}`} onChange={() => setColor({ tint: p })} />
              <span className="workshop-swatch-chip" style={{ background: FX_PALETTE[p] }} aria-hidden="true" />
              {t(`fx.palette.${p}`)}
            </label>
          ))}
          <label className="workshop-swatch">
            <input type="radio" name={`${id}-color`} checked={choice === 'custom'} onChange={() => setColor({ custom })} />
            {t('fx.color.custom')}
          </label>
        </div>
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
      </fieldset>

      {(leaves.object || leaves.hex || leaves.global) && (
        <fieldset className="workshop-fx-group">
          <legend>{t('fx.board')}</legend>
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
        </fieldset>
      )}

      <fieldset className="workshop-fx-group">
        <legend>{t('fx.sounds')}</legend>
        <SoundChoice label={t('fx.sound.cast')} value={fx.castSound} options={CAST_SOUNDS} defaultLabel={t('fx.sound.castDefault')} onChange={(v) => set({ castSound: v as CardFx['castSound'] })} />
        <SoundChoice
          label={t('fx.sound.impact')}
          value={fx.impactSound}
          options={IMPACT_SOUNDS}
          defaultLabel={t('fx.sound.impactDefault')}
          onChange={(v) => set({ impactSound: v as CardFx['impactSound'] })}
        />
      </fieldset>
    </fieldset>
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
      <Button size="sm" disabled={!value || value === 'none'} onClick={() => value && void play(value)}>
        {t('fx.sound.play', { sound: label })}
      </Button>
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

/** Every painting a card may use: the chosen effect's first ("Suggested"), then grouped by effect, then the rest. */
export function ArtPicker({ id, card, onChange }: { id: string; card: CustomCard; onChange: (key: string) => void }) {
  const groups = useMemo(() => {
    // the base cards' paintings and the generic ones painted for the effects
    const all = [...new Set([...ALL_CARDS.map((c) => c.illustration), ...Object.values(ILLUSTRATIONS_BY_EFFECT).flat()])];
    const used = new Set<string>();
    const take = (keys: string[]) => keys.filter((k) => all.includes(k) && !used.has(k) && used.add(k));
    const chosen = card.fx?.effect && card.fx.effect !== 'none' ? card.fx.effect : null;
    const out: { label: string; keys: string[] }[] = [];
    if (chosen) out.push({ label: t('fx.art.suggestedFor', { effect: t(`fx.effect.${chosen}`) }), keys: take(ILLUSTRATIONS_BY_EFFECT[chosen]) });
    for (const [k, keys] of Object.entries(ILLUSTRATIONS_BY_EFFECT)) if (k !== chosen) out.push({ label: t(`fx.effect.${k}`), keys: take(keys) });
    out.push({ label: t('fx.art.other'), keys: take(all) });
    return out.filter((g) => g.keys.length);
  }, [card.fx?.effect]);
  return (
    <select id={id} value={card.look.illustration} onChange={(e) => onChange(e.target.value)}>
      {groups.map((g) => (
        <optgroup key={g.label} label={g.label}>
          {g.keys.map((k) => (
            <option key={k} value={k}>
              {artName(k)}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

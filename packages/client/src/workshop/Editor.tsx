// The Workshop's editor (specs/012-card-creator, redesigned in specs/020-workshop-redesign): its own lazy chunk, with
// the controls it uses, so the screen's chunk stays in its budget.
import { lazy, Suspense, useId, useState, type ReactNode } from 'react';
import { BUILTIN_PARAMS, CUSTOM_EXTRA_TRAITS, DURATIONS, LIMITS, SCHOOLS, TRAITS, type CustomCard, type CustomIssue } from '@wizwar/engine';
import { blankBehavior } from './blankBehavior';
import { plain, withBehavior, withFx } from './cardEdit';
import { generatedText } from './customCards';
import { issueText } from './issueText';
import { cardName, formatList, label, t, traitName } from '../i18n';
import { Loading, Panel } from '../ui';
import { Choice, Section, Switch, ToggleChip } from './workshopControls';
import { artName } from './fxChoices';
import { registerMessages } from '../i18n';
import enEditor from '../../../../data/locales/en.workshopui.json';

registerMessages(enEditor as Record<string, string>);

const AbilityEditor = lazy(() => import('./BlockEditor'));
const ItemEditor = lazy(() => import('./BlockEditor').then((x) => ({ default: x.ItemEditor })));
const FxPicker = lazy(() => import('./FxPicker'));
const ArtPicker = lazy(() => import('./FxPicker').then((x) => ({ default: x.ArtPicker })));
/** The traits most cards use: always shown; the rest, and any chosen one, show after "more". */
const COMMON_TRAITS = ['Fire', 'Water', 'Lightning', 'Curse', 'Global'];

function Traits({ card, onChange }: { card: CustomCard; onChange: (patch: Partial<CustomCard>) => void }) {
  const all = [...TRAITS, ...(card.type === 'item' ? CUSTOM_EXTRA_TRAITS : [])];
  const [more, setMore] = useState(false);
  const shown = all.filter((x) => more || COMMON_TRAITS.includes(x) || card.traits.includes(x));
  const hidden = all.length - shown.length;
  const id = useId();
  return (
    <fieldset className="workshop-traits" aria-describedby={`${id}-help`}>
      <legend>{t('workshop.field.traits')}</legend>
      <p id={`${id}-help`} className="muted">
        {t('workshop.traits.help')}
      </p>
      <div className="wr-chips">
        {shown.map((x) => (
          <ToggleChip key={x} pressed={card.traits.includes(x)} onChange={(on) => onChange({ traits: on ? [...card.traits, x] : card.traits.filter((y) => y !== x) })}>
            {traitName(x)}
          </ToggleChip>
        ))}
        {(hidden > 0 || more) && (
          <button type="button" className="chip wr-chip" aria-expanded={more} onClick={() => setMore(!more)}>
            {more ? t('workshop.traits.fewer') : t('workshop.traits.more', { n: hidden })}
          </button>
        )}
      </div>
      {card.type === 'attack' && (
        <Switch checked={(card.types as string[]).includes('creatureAttack')} onChange={(on) => onChange({ types: (on ? ['attack', 'creatureAttack'] : ['attack']) as CustomCard['types'] })}>
          {t('workshop.field.creatureAttack')}
        </Switch>
      )}
    </fieldset>
  );
}

const schoolName = (s: string) => t(`school.${s}`);

function Field({ label: text, children, hint, error }: { label: string; children: (id: string, describedBy?: string) => ReactNode; hint?: string; error?: string }) {
  const id = useId();
  const hintId = hint || error ? `${id}-hint` : undefined;
  return (
    <div className={`workshop-field ${error ? 'invalid' : ''}`}>
      <label htmlFor={id}>{text}</label>
      {children(id, hintId)}
      {(hint || error) && (
        <small id={hintId} className={error ? 'workshop-error' : 'muted'}>
          {error ?? hint}
        </small>
      )}
    </div>
  );
}

function Stepper({ id, value, min, max, onChange, describedBy }: { id: string; value: number; min: number; max: number; onChange: (n: number) => void; describedBy?: string }) {
  const clamp = (n: number) => Math.max(min, Math.min(max, n));
  return (
    <span className="workshop-stepper">
      <button type="button" aria-label={t('workshop.less')} onClick={() => onChange(clamp(value - 1))} disabled={value <= min}>
        −
      </button>
      <input
        id={id}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        value={value}
        aria-describedby={describedBy}
        onChange={(e) => e.target.value !== '' && onChange(Math.trunc(Number(e.target.value)))}
      />
      <button type="button" aria-label={t('workshop.more')} onClick={() => onChange(clamp(value + 1))} disabled={value >= max}>
        +
      </button>
    </span>
  );
}

export default function Editor({ card, issues, onChange }: { card: CustomCard; issues: CustomIssue[]; onChange: (c: CustomCard) => void }) {
  const err = (field: string) => {
    const i = issues.find((x) => x.field === field);
    return i ? t(`workshop.issue.${i.key}`, i.params) : undefined;
  };
  const set = (patch: Partial<CustomCard>) => onChange({ ...card, ...patch });
  const b = card.behavior;
  const params = b.kind === 'builtin' ? (BUILTIN_PARAMS[b.of] ?? []) : [];
  const generated = plain(generatedText(card));
  const blocks = b.kind === 'blocks' ? b : null;
  const blockType = card.type === 'counter' ? 'counter' : card.type === 'neutral' ? 'neutral' : card.type === 'item' ? 'item' : 'attack';
  const ability = blocks?.cast ?? blocks?.counter;
  const auto = card.text === '';
  const of = (test: (f: string) => boolean) => issues.filter((i) => test(i.field)).length;
  const problems = {
    basics: of((f) => !/^(text|look|fx)/.test(f) && !/\.(target|steps)|item/.test(f)),
    target: of((f) => f.includes('.target')),
    steps: of((f) => /\.steps|item/.test(f)),
    text: of((f) => f.startsWith('text')),
    art: of((f) => f.startsWith('look')),
    fx: of((f) => f.startsWith('fx')),
  };
  const sum = (n: number, text: string) => (n ? t('workshop.sum.problems', { n }) : text);
  let n = 0;
  return (
    <Panel as="section" className="workshop-editor" aria-labelledby="workshop-editor-title">
      <h2 id="workshop-editor-title">{t('workshop.editor.title')}</h2>
      {blocks && <p className="muted">{t('workshop.editor.blocks')}</p>}
      {card.clonedFrom && <p className="muted">{t(b.kind === 'builtin' ? 'workshop.editor.sealed' : 'workshop.editor.energy', { name: cardName(card.clonedFrom) })}</p>}
      <Section
        n={++n}
        open
        title={t('workshop.sec.basics')}
        problems={problems.basics}
        summary={sum(
          problems.basics,
          blocks ? t('workshop.sum.basics', { type: label('type', blockType), duration: label('duration', card.duration ?? 'instant'), n: card.copies }) : t('workshop.sum.copies', { n: card.copies }),
        )}
      >
        <Field label={t('workshop.field.name')} error={err('name')} hint={t('workshop.chars', { n: card.name.length, max: LIMITS.name })}>
          {(id, d) => <input id={id} dir="auto" maxLength={LIMITS.name} value={card.name} aria-describedby={d} aria-invalid={!!err('name')} onChange={(e) => set({ name: e.target.value })} />}
        </Field>
        {blocks && (
          <>
            <div className="workshop-field">
              <span className="wr-lbl" aria-hidden="true">
                {t('workshop.field.type')}
              </span>
              <Choice
                label={t('workshop.field.type')}
                value={blockType}
                options={['attack', 'neutral', 'counter', 'item'] as const}
                name={(x) => label('type', x)}
                onChange={(type) => onChange(withBehavior({ ...card, type, types: [type], ...(type === 'item' ? { duration: 'permanent' as const } : {}) }, blankBehavior(type)))}
              />
            </div>
            <div className="workshop-field">
              <span className="wr-lbl" aria-hidden="true">
                {t('workshop.field.duration')}
              </span>
              <Choice label={t('workshop.field.duration')} value={card.duration ?? 'instant'} options={DURATIONS} name={(x) => label('duration', x)} onChange={(duration) => set({ duration })} />
            </div>
          </>
        )}
        {params.map((p) => (
          <Field key={p.key} label={t(`workshop.param.${p.key}`)} error={err(`params.${p.key}`)} hint={t('workshop.range', { min: p.min, max: p.max, base: p.default })}>
            {(id, d) => (
              <Stepper
                id={id}
                describedBy={d}
                value={b.kind === 'builtin' ? (b.params[p.key] ?? p.default) : p.default}
                min={p.min}
                max={p.max}
                onChange={(n) => b.kind === 'builtin' && set({ behavior: { ...b, params: { ...b.params, [p.key]: n } } })}
              />
            )}
          </Field>
        ))}
        {card.type === 'energy' && (
          <Field label={t('workshop.field.energyValue')} error={err('energyValue')}>
            {(id, d) => (
              <Stepper
                id={id}
                describedBy={d}
                value={card.energyValue ?? 1}
                min={1}
                max={card.energyKind === 'random' ? LIMITS.randomBonus : LIMITS.energyValue}
                onChange={(n) => set({ energyValue: n })}
              />
            )}
          </Field>
        )}
        {card.type === 'energy' && (
          <div className="workshop-field">
            <span className="wr-lbl" aria-hidden="true">
              {t('workshop.field.energyKind')}
            </span>
            <Choice
              label={t('workshop.field.energyKind')}
              value={card.energyKind ?? 'plain'}
              options={['plain', 'random', 'flash'] as const}
              name={(x) => t(`workshop.energyKind.${x}`)}
              onChange={(x) => {
                const k = x === 'plain' ? undefined : x;
                set({ energyKind: k, ...(k === 'random' ? { energyValue: Math.min(card.energyValue ?? 1, LIMITS.randomBonus) } : {}) });
              }}
            />
            {err('energyKind') && <small className="workshop-error">{err('energyKind')}</small>}
          </div>
        )}
        <Field label={t('workshop.field.copies')} error={err('copies')}>
          {(id, d) => <Stepper id={id} describedBy={d} value={card.copies} min={1} max={LIMITS.copies} onChange={(n) => set({ copies: n })} />}
        </Field>
        {!blocks && (
          <dl className="workshop-locked">
            <dt>{t('workshop.field.type')}</dt>
            <dd>{card.types.map((x) => label('type', x)).join(' · ')}</dd>
            {card.type !== 'energy' && (
              <>
                <dt>{t('workshop.field.range')}</dt>
                <dd>{card.ranges.map((x) => label('range', x)).join(' · ')}</dd>
                <dt>{t('workshop.field.duration')}</dt>
                <dd>{card.duration ? label('duration', card.duration) : '—'}</dd>
                <dt>{t('workshop.field.traits')}</dt>
                <dd>{card.traits.length ? card.traits.map(traitName).join(' · ') : '—'}</dd>
              </>
            )}
          </dl>
        )}
      </Section>
      {blocks && ability && (
        <Section
          n={++n}
          open
          title={t('workshop.sec.target')}
          problems={problems.target}
          summary={sum(problems.target, [t(`workshop.block.target.${ability.target.kind}`), 'range' in ability.target ? label('range', ability.target.range) : ''].filter(Boolean).join(' · '))}
        >
          <Suspense fallback={<Loading variant="inline" label={t('workshop.block.loading')} />}>
            {blocks.cast && <AbilityEditor ability={blocks.cast} counter={false} part="target" onChange={(cast) => onChange(withBehavior(card, { ...blocks, cast }))} />}
            {blocks.counter && <AbilityEditor ability={blocks.counter} counter part="target" onChange={(counter) => onChange(withBehavior(card, { ...blocks, counter }))} />}
          </Suspense>
        </Section>
      )}
      {blocks && (
        <Section
          n={++n}
          open
          title={t('workshop.sec.does')}
          problems={problems.steps}
          summary={sum(problems.steps, formatList((ability?.steps ?? []).map((s) => t(`workshop.block.do.${s.do}`))) || t('workshop.sum.none'))}
        >
          <Suspense fallback={<Loading variant="inline" label={t('workshop.block.loading')} />}>
            {blocks.cast && <AbilityEditor ability={blocks.cast} counter={false} part="steps" onChange={(cast) => onChange(withBehavior(card, { ...blocks, cast }))} />}
            {blocks.counter && <AbilityEditor ability={blocks.counter} counter part="steps" onChange={(counter) => onChange(withBehavior(card, { ...blocks, counter }))} />}
            {blocks.item && <ItemEditor item={blocks.item} onChange={(item) => onChange(withBehavior(card, { ...blocks, item }))} />}
          </Suspense>
        </Section>
      )}
      {blocks && (
        <Section n={++n} title={t('workshop.sec.traits')} summary={card.traits.length ? formatList(card.traits.map(traitName)) : t('workshop.sum.none')}>
          <Traits card={card} onChange={set} />
        </Section>
      )}
      {card.type !== 'energy' && (
        <Section n={++n} open title={t('workshop.sec.text')} problems={problems.text} summary={sum(problems.text, auto ? t('workshop.sum.textAuto') : t('workshop.sum.textOwn'))}>
          <div className={`workshop-field ${err('text') ? 'invalid' : ''}`}>
            <Switch checked={auto} onChange={(on) => set({ text: on ? '' : generated })} describedBy="workshop-text-hint">
              {t('workshop.text.writeForMe')}
            </Switch>
            <TextBox auto={auto} value={card.text} generated={generated} error={err('text')} onChange={(text) => set({ text })} />
          </div>
        </Section>
      )}
      <Section n={++n} title={t('workshop.sec.art')} problems={problems.art} summary={sum(problems.art, artName(card.look.illustration))}>
        <Field label={t('workshop.field.illustration')}>
          {(id) => (
            <Suspense fallback={<Loading variant="inline" />}>
              <ArtPicker id={id} card={card} onChange={(illustration) => set({ look: { ...card.look, illustration } })} />
            </Suspense>
          )}
        </Field>
        <Field label={t('workshop.field.school')} hint={t('workshop.school.hint')}>
          {(id, d) => (
            <select id={id} aria-describedby={d} value={card.look.school} onChange={(e) => set({ look: { ...card.look, school: e.target.value } })}>
              {SCHOOLS.map((s) => (
                <option key={s} value={s}>
                  {schoolName(s)}
                </option>
              ))}
            </select>
          )}
        </Field>
      </Section>
      {card.type !== 'energy' && (
        <Section n={++n} title={t('workshop.sec.fx')} problems={problems.fx} summary={sum(problems.fx, card.fx ? t('workshop.sum.fxOwn') : t('workshop.sum.fxDefault'))}>
          <Suspense fallback={<Loading variant="inline" />}>
            <FxPicker card={card} onChange={(fx) => onChange(withFx(card, fx))} onSuggestArt={(illustration) => set({ look: { ...card.look, illustration } })} />
          </Suspense>
          {issues
            .filter((i) => i.field.startsWith('fx'))
            .map((i) => (
              <p key={i.field} className="workshop-error">
                {issueText(i)}
              </p>
            ))}
        </Section>
      )}
    </Panel>
  );
}

function TextBox({ auto, value, generated, error, onChange }: { auto: boolean; value: string; generated: string; error?: string; onChange: (t: string) => void }) {
  const id = useId();
  return (
    <>
      <label htmlFor={id} className="vh">
        {t('workshop.field.text')}
      </label>
      <textarea
        id={id}
        dir="auto"
        rows={4}
        maxLength={LIMITS.text}
        readOnly={auto}
        value={auto ? generated : value}
        placeholder={generated}
        aria-describedby="workshop-text-hint"
        aria-invalid={!!error}
        onChange={(e) => onChange(e.target.value)}
      />
      <small id="workshop-text-hint" className={error ? 'workshop-error' : 'muted'}>
        {error ?? (auto ? t('workshop.text.generatedHint') : t('workshop.chars', { n: value.length, max: LIMITS.text }))}
      </small>
    </>
  );
}

// The building-block editor (specs/012-card-creator phase 2): a card's target and its steps (damage, stun, heal, draw,
// teleport, push, walls and doors, objects, cancel, statuses, if/else) with small formulas. Every control is a native,
// labelled input; steps move with buttons (no dragging needed).
import { useId, type ReactNode } from 'react';
import {
  BLOCK_LIMITS,
  COND_KINDS,
  COUNTS,
  ELEMENTS,
  OBJECTS,
  V1_STATUSES,
  STEP_KINDS,
  TARGET_KINDS,
  TRAITS,
  stepFits,
  type Ability,
  type Cond,
  type Expr,
  type Step,
  type TargetSpec,
} from '@wizwar/engine';
import { label, t, traitName } from '../i18n';
import { Button, IconButton } from '../ui';

const RANGES = ['caster', 'adjacent', 'los', 'anywhere'] as const;

function Select<T extends string>({ label: text, value, options, onChange, name }: { label: string; value: T; options: readonly T[]; onChange: (v: T) => void; name: (v: T) => string }) {
  const id = useId();
  return (
    <span className="block-field">
      <label htmlFor={id}>{text}</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map((o) => (
          <option key={o} value={o}>
            {name(o)}
          </option>
        ))}
      </select>
    </span>
  );
}

function NumberIn({ label: text, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (n: number) => void }) {
  const id = useId();
  return (
    <span className="block-field">
      <label htmlFor={id}>{text}</label>
      <input
        id={id}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        value={value}
        onChange={(e) => e.target.value !== '' && onChange(Math.max(min, Math.min(max, Math.trunc(Number(e.target.value)))))}
      />
    </span>
  );
}

/** A formula: a fixed number, the energy spent (doubled or not, plus or minus), or a count. */
function ExprEditor({ label: text, value, max, onChange }: { label: string; value: Expr; max: number; onChange: (e: Expr) => void }) {
  const mode = typeof value === 'number' ? 'fixed' : 'energy' in value ? 'energy' : 'count';
  return (
    <fieldset className="block-expr">
      <legend>{text}</legend>
      <Select
        label={t('workshop.block.expr.mode')}
        value={mode}
        options={['fixed', 'energy', 'count'] as const}
        name={(m) => t(`workshop.block.expr.${m}`)}
        onChange={(m) => onChange(m === 'fixed' ? 1 : m === 'energy' ? { energy: true } : { count: 'casterItems' })}
      />
      {typeof value === 'number' && <NumberIn label={t('workshop.block.expr.value')} value={value} min={0} max={max} onChange={onChange} />}
      {typeof value === 'object' && 'energy' in value && (
        <>
          <Select
            label={t('workshop.block.expr.times')}
            value={String(value.mul ?? 1) as '1' | '2'}
            options={['1', '2'] as const}
            name={(x) => t('workshop.block.expr.timesN', { n: Number(x) })}
            onChange={(x) => onChange({ ...value, mul: Number(x) as 1 | 2 })}
          />
          <NumberIn label={t('workshop.block.expr.add')} value={value.add ?? 0} min={-BLOCK_LIMITS.add} max={BLOCK_LIMITS.add} onChange={(n) => onChange({ ...value, add: n })} />
        </>
      )}
      {typeof value === 'object' && 'count' in value && (
        <>
          <Select
            label={t('workshop.block.expr.count')}
            value={value.count}
            options={COUNTS}
            name={(c) => t(`workshop.block.count.${c}`)}
            onChange={(c) => onChange({ ...value, count: c, ...(c === 'targetItemsWithTrait' ? { trait: value.trait ?? 'Magic Stone' } : {}) })}
          />
          {value.count === 'targetItemsWithTrait' && (
            <Select label={t('workshop.field.traits')} value={value.trait ?? 'Magic Stone'} options={TRAITS} name={traitName} onChange={(x) => onChange({ ...value, trait: x })} />
          )}
          <NumberIn label={t('workshop.block.expr.add')} value={value.add ?? 0} min={-BLOCK_LIMITS.add} max={BLOCK_LIMITS.add} onChange={(n) => onChange({ ...value, add: n })} />
          <NumberIn label={t('workshop.block.expr.max')} value={value.max ?? max} min={0} max={max} onChange={(n) => onChange({ ...value, max: n })} />
        </>
      )}
    </fieldset>
  );
}

/** A new step of a kind, with sensible defaults. */
export function newStep(kind: Step['do']): Step {
  switch (kind) {
    case 'damage':
      return { do: 'damage', amount: 3 };
    case 'stun':
      return { do: 'stun', amount: 1 };
    case 'heal':
      return { do: 'heal', amount: 2, who: 'caster' };
    case 'draw':
      return { do: 'draw', amount: 1, who: 'caster' };
    case 'teleport':
      return { do: 'teleport' };
    case 'push':
      return { do: 'push', distance: 1 };
    case 'createEdge':
      return { do: 'createEdge', edge: 'wall', cracks: 5 };
    case 'destroyEdge':
      return { do: 'destroyEdge', splash: 2 };
    case 'createObject':
      return { do: 'createObject', object: 'rosebush' };
    case 'cancelFrame':
      return { do: 'cancelFrame' };
    case 'status':
      return { do: 'status', status: 'strength' };
    case 'if':
      return { do: 'if', cond: { rollAtLeast: 4 }, then: [{ do: 'damage', amount: 2 }] };
    case 'dot':
      return { do: 'dot', amount: 1, tokens: 3 };
    case 'global':
      return { do: 'global', rules: [{ rule: 'losMax', squares: 1 }] };
  }
}

function newCond(kind: (typeof COND_KINDS)[number]): Cond {
  return kind === 'targetHasTrait'
    ? { targetHasTrait: 'Fire' }
    : kind === 'casterInHome'
      ? { casterInHome: true }
      : kind === 'targetLifeAtMost'
        ? { targetLifeAtMost: 5 }
        : kind === 'rollAtLeast'
          ? { rollAtLeast: 4 }
          : { energySpentAtLeast: 3 };
}

function CondEditor({ value, onChange }: { value: Cond; onChange: (c: Cond) => void }) {
  const kind = Object.keys(value)[0] as (typeof COND_KINDS)[number];
  const v = (value as Record<string, unknown>)[kind];
  return (
    <div className="block-row">
      <Select label={t('workshop.block.cond')} value={kind} options={COND_KINDS} name={(k) => t(`workshop.block.cond.${k}`)} onChange={(k) => onChange(newCond(k))} />
      {kind === 'targetHasTrait' && <Select label={t('workshop.field.traits')} value={v as string} options={TRAITS} name={traitName} onChange={(x) => onChange({ targetHasTrait: x })} />}
      {(kind === 'targetLifeAtMost' || kind === 'rollAtLeast' || kind === 'energySpentAtLeast') && (
        <NumberIn
          label={t('workshop.block.expr.value')}
          value={v as number}
          min={kind === 'rollAtLeast' ? 1 : 0}
          max={kind === 'rollAtLeast' ? BLOCK_LIMITS.roll : kind === 'targetLifeAtMost' ? BLOCK_LIMITS.life : 9}
          onChange={(n) => onChange({ [kind]: n } as Cond)}
        />
      )}
    </div>
  );
}

function StepFields({ step, onChange }: { step: Step; onChange: (s: Step) => void }): ReactNode {
  switch (step.do) {
    case 'damage':
      return (
        <>
          <ExprEditor label={t('workshop.param.damage')} value={step.amount} max={BLOCK_LIMITS.damage} onChange={(amount) => onChange({ ...step, amount })} />
          <div className="block-row">
            <Select
              label={t('workshop.block.element')}
              value={step.element ?? 'none'}
              options={['none', ...ELEMENTS] as const}
              name={(e) => t(`workshop.block.element.${e}`)}
              onChange={(e) => onChange({ ...step, element: e === 'none' ? undefined : e })}
            />
            <Select
              label={t('workshop.block.kindOfDamage')}
              value={step.physical ? 'physical' : 'magical'}
              options={['magical', 'physical'] as const}
              name={(k) => t(`workshop.block.damage.${k}`)}
              onChange={(k) => onChange({ ...step, physical: k === 'physical' || undefined })}
            />
          </div>
        </>
      );
    case 'stun':
      return (
        <>
          <ExprEditor label={t('workshop.param.stun')} value={step.amount} max={BLOCK_LIMITS.small} onChange={(amount) => onChange({ ...step, amount })} />
          <Select
            label={t('workshop.block.when')}
            value={step.onlyIfDamaged ? 'damaged' : 'always'}
            options={['always', 'damaged'] as const}
            name={(w) => t(`workshop.block.when.${w}`)}
            onChange={(w) => onChange({ ...step, onlyIfDamaged: w === 'damaged' || undefined })}
          />
        </>
      );
    case 'heal':
    case 'draw':
      return (
        <>
          <ExprEditor
            label={t(step.do === 'heal' ? 'workshop.block.heal.amount' : 'workshop.param.draw')}
            value={step.amount}
            max={BLOCK_LIMITS.small}
            onChange={(amount) => onChange({ ...step, amount })}
          />
          <Select label={t('workshop.block.who')} value={step.who} options={['caster', 'target'] as const} name={(w) => t(`workshop.block.who.${w}`)} onChange={(who) => onChange({ ...step, who })} />
        </>
      );
    case 'push':
      return <ExprEditor label={t('workshop.block.push.distance')} value={step.distance} max={BLOCK_LIMITS.push} onChange={(distance) => onChange({ ...step, distance })} />;
    case 'createEdge':
      return (
        <div className="block-row">
          <Select label={t('workshop.block.edge')} value={step.edge} options={['wall', 'door'] as const} name={(e) => t(`workshop.block.edge.${e}`)} onChange={(edge) => onChange({ ...step, edge })} />
          <NumberIn label={t('workshop.block.cracks')} value={step.cracks} min={1} max={BLOCK_LIMITS.cracks} onChange={(cracks) => onChange({ ...step, cracks })} />
        </div>
      );
    case 'destroyEdge':
      return <NumberIn label={t('workshop.param.splash')} value={step.splash} min={0} max={BLOCK_LIMITS.splash} onChange={(splash) => onChange({ ...step, splash })} />;
    case 'createObject':
      return <Select label={t('workshop.block.object')} value={step.object} options={OBJECTS} name={(o) => t(`workshop.block.object.${o}`)} onChange={(object) => onChange({ ...step, object })} />;
    case 'status':
      return <Select label={t('workshop.block.status')} value={step.status} options={V1_STATUSES} name={(x) => t(`workshop.block.status.${x}`)} onChange={(status) => onChange({ ...step, status })} />;
    default:
      return null;
  }
}

function StepsEditor({ steps, target, counter, depth, onChange, label: text }: { steps: Step[]; target: TargetSpec; counter: boolean; depth: number; onChange: (s: Step[]) => void; label: string }) {
  // v2 steps (damage over time) come to the editor with 4.9
  const kinds = STEP_KINDS.filter((k) => k !== 'dot' && k !== 'global' && stepFits(k, target.kind) && (k !== 'cancelFrame' || counter) && (k !== 'if' || depth < BLOCK_LIMITS.ifDepth));
  const set = (i: number, s: Step) => onChange(steps.map((x, j) => (j === i ? s : x)));
  const move = (i: number, d: -1 | 1) => {
    const out = [...steps];
    [out[i], out[i + d]] = [out[i + d], out[i]];
    onChange(out);
  };
  return (
    <fieldset className="block-steps">
      <legend>{text}</legend>
      <ol>
        {steps.map((s, i) => (
          <li key={i} className="block-step">
            <div className="block-row">
              <Select
                label={t('workshop.block.step', { n: i + 1 })}
                value={s.do}
                options={kinds.includes(s.do) ? kinds : [s.do, ...kinds]}
                name={(k) => t(`workshop.block.do.${k}`)}
                onChange={(k) => set(i, newStep(k))}
              />
              <span className="block-tools">
                <IconButton onClick={() => move(i, -1)} disabled={i === 0} label={t('workshop.block.up', { n: i + 1 })} icon="↑" />
                <IconButton onClick={() => move(i, 1)} disabled={i === steps.length - 1} label={t('workshop.block.down', { n: i + 1 })} icon="↓" />
                <IconButton onClick={() => onChange(steps.filter((_, j) => j !== i))} disabled={steps.length === 1} label={t('workshop.block.remove', { n: i + 1 })} icon="✕" />
              </span>
            </div>
            <StepFields step={s} onChange={(x) => set(i, x)} />
            {s.do === 'if' && (
              <div className="block-if">
                <CondEditor value={s.cond} onChange={(cond) => set(i, { ...s, cond })} />
                <StepsEditor label={t('workshop.block.then')} steps={s.then} target={target} counter={counter} depth={depth + 1} onChange={(then) => set(i, { ...s, then })} />
                {s.else ? (
                  <>
                    <StepsEditor label={t('workshop.block.else')} steps={s.else} target={target} counter={counter} depth={depth + 1} onChange={(e) => set(i, { ...s, else: e })} />
                    <Button size="sm" onClick={() => set(i, { ...s, else: undefined })}>
                      {t('workshop.block.removeElse')}
                    </Button>
                  </>
                ) : (
                  <Button size="sm" onClick={() => set(i, { ...s, else: [newStep(kinds.find((k) => k !== 'if') ?? 'heal')] })}>
                    {t('workshop.block.addElse')}
                  </Button>
                )}
              </div>
            )}
          </li>
        ))}
      </ol>
      <Button size="sm" onClick={() => onChange([...steps, newStep(kinds.find((k) => k !== 'if') ?? 'heal')])} disabled={steps.length >= BLOCK_LIMITS.steps}>
        {t('workshop.block.add')}
      </Button>
    </fieldset>
  );
}

/** A default target of a kind. */
function newTarget(kind: TargetSpec['kind']): TargetSpec {
  return kind === 'self'
    ? { kind }
    : kind === 'frame'
      ? { kind, of: 'any' }
      : kind === 'edge'
        ? { kind, range: 'los', is: 'open' }
        : kind === 'area'
          ? { kind, shape: 'losWizards' }
          : { kind, range: 'los' };
}

function TargetEditor({ value, counter, onChange }: { value: TargetSpec; counter: boolean; onChange: (t: TargetSpec) => void }) {
  const kinds = TARGET_KINDS.filter((k) => k !== 'area' && k !== 'board' && (k === 'frame') === counter);
  return (
    <fieldset className="block-target">
      <legend>{t('workshop.block.target')}</legend>
      <div className="block-row">
        <Select label={t('workshop.block.target.kind')} value={value.kind} options={kinds} name={(k) => t(`workshop.block.target.${k}`)} onChange={(k) => onChange(newTarget(k))} />
        {'range' in value && <Select label={t('workshop.field.range')} value={value.range} options={RANGES} name={(r) => label('range', r)} onChange={(range) => onChange({ ...value, range })} />}
        {value.kind === 'wizard' && (
          <Select
            label={t('workshop.block.who')}
            value={value.self && value.others === false ? 'self' : value.self ? 'any' : 'others'}
            options={['others', 'any', 'self'] as const}
            name={(w) => t(`workshop.block.wizards.${w}`)}
            onChange={(w) => onChange({ ...value, self: w !== 'others', others: w !== 'self' })}
          />
        )}
        {value.kind === 'edge' && (
          <Select
            label={t('workshop.block.edgeIs')}
            value={value.is}
            options={['open', 'wallOrDoor'] as const}
            name={(x) => t(`workshop.block.edgeIs.${x}`)}
            onChange={(is) => onChange({ ...value, is })}
          />
        )}
        {value.kind === 'frame' && (
          <Select
            label={t('workshop.block.frameOf')}
            value={value.of}
            options={['any', 'attack', 'neutral', 'targetsMe'] as const}
            name={(x) => t(`workshop.block.frameOf.${x}`)}
            onChange={(of) => onChange({ ...value, of })}
          />
        )}
      </div>
    </fieldset>
  );
}

/** Steps that still fit a new target (the rest are dropped); at least one step remains. */
function refit(steps: Step[], target: TargetSpec, counter: boolean): Step[] {
  const ok = steps.filter((s) => stepFits(s.do, target.kind) && (s.do !== 'cancelFrame' || counter));
  return ok.length
    ? ok
    : [
        newStep(
          counter
            ? 'cancelFrame'
            : target.kind === 'square'
              ? 'createObject'
              : target.kind === 'edge'
                ? target.is === 'open'
                  ? 'createEdge'
                  : 'destroyEdge'
                : target.kind === 'self'
                  ? 'draw'
                  : 'damage',
        ),
      ];
}

export default function AbilityEditor({ ability, counter, onChange }: { ability: Ability; counter: boolean; onChange: (a: Ability) => void }) {
  return (
    <>
      <TargetEditor value={ability.target} counter={counter} onChange={(target) => onChange({ target, steps: refit(ability.steps, target, counter) })} />
      <StepsEditor label={t('workshop.block.steps')} steps={ability.steps} target={ability.target} counter={counter} depth={0} onChange={(steps) => onChange({ ...ability, steps })} />
    </>
  );
}

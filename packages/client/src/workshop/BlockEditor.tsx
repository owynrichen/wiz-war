// The building-block editor (specs/012-card-creator phase 2): a card's target and its steps (damage, stun, heal, draw,
// teleport, push, walls and doors, objects, cancel, statuses, if/else) with small formulas; format v2 (phase 4.9): item
// modifiers and uses, area targets, statuses with turns, damage over time, global effects. Every control is a native,
// labelled input; steps move with buttons (no dragging needed).
import { useId, useRef, useState, type ReactNode } from 'react';
import {
  AREA_SHAPES,
  BLOCK_LIMITS,
  COND_KINDS,
  GLOBAL_RULE_KINDS,
  GLOBAL_STATS,
  ITEM_STATS,
  STATUSES,
  COUNTS,
  ELEMENTS,
  HEX_KINDS,
  OBJECTS,
  STEP_KINDS,
  SUMMON_KINDS,
  TARGET_KINDS,
  TRAITS,
  stepFits,
  type Ability,
  type GlobalOnCast,
  type GlobalRuleSpec,
  type ItemBlocks,
  type ItemStat,
  type Cond,
  type Expr,
  type Step,
  type TargetSpec,
} from '@wizwar/engine';
import { label, t, traitName } from '../i18n';
import { Button, IconButton } from '../ui';
import { Choice } from './workshopControls';
import { useDismiss } from './useDismiss';

const RANGES = ['caster', 'adjacent', 'los', 'sector', 'anywhere'] as const;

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

/** A short choice as a segmented control, with its label above (the same field shape as Select). */
function Pick<T extends string>({ label: text, value, options, onChange, name }: { label: string; value: T; options: readonly T[]; onChange: (v: T) => void; name: (v: T) => string }) {
  return (
    <div className="block-field">
      <span className="wr-lbl" aria-hidden="true">
        {text}
      </span>
      <Choice label={text} value={value} options={options} name={name} onChange={onChange} small />
    </div>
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
  const mode = typeof value === 'number' ? 'fixed' : 'energy' in value ? 'energy' : 'roll' in value ? 'roll' : 'count';
  return (
    <fieldset className="block-expr">
      <legend>{text}</legend>
      <Pick
        label={t('workshop.block.expr.mode')}
        value={mode}
        options={['fixed', 'energy', 'count', 'roll'] as const}
        name={(m) => t(`workshop.block.expr.${m}`)}
        onChange={(m) => onChange(m === 'fixed' ? 1 : m === 'energy' ? { energy: true } : m === 'roll' ? { roll: 1 } : { count: 'casterItems' })}
      />
      {typeof value === 'object' && 'roll' in value && (
        <>
          <Select
            label={t('workshop.block.expr.dice')}
            value={String(value.roll) as '1' | '2'}
            options={['1', '2'] as const}
            name={(x) => t('workshop.block.expr.diceN', { n: Number(x) })}
            onChange={(x) => onChange({ ...value, roll: Number(x) as 1 | 2 })}
          />
          <NumberIn label={t('workshop.block.expr.add')} value={value.add ?? 0} min={-BLOCK_LIMITS.add} max={BLOCK_LIMITS.add} onChange={(n) => onChange({ ...value, add: n })} />
          <Select
            label={t('workshop.block.expr.half')}
            value={value.half ? 'yes' : 'no'}
            options={['no', 'yes'] as const}
            name={(x) => t(`workshop.block.expr.half.${x}`)}
            onChange={(x) => onChange({ ...value, half: x === 'yes' || undefined })}
          />
        </>
      )}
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
    case 'discard':
      return { do: 'discard', amount: 1 };
    case 'moveTarget':
      return { do: 'moveTarget', distance: 2 };
    case 'drop':
      return { do: 'drop' };
    case 'endPhase':
      return { do: 'endPhase' };
    case 'rollTable':
      return { do: 'rollTable', rows: [[{ do: 'damage', amount: 2 }], [{ do: 'stun', amount: 1 }]] };
    case 'createHex':
      return { do: 'createHex', hex: 'hex-of-pain' };
    case 'teleportTarget':
      return { do: 'teleportTarget', distance: { energy: true } };
    case 'drag':
      return { do: 'drag', distance: { energy: true } };
    case 'lifeForMove':
      return { do: 'lifeForMove', amount: 2 };
    case 'rotateSector':
      return { do: 'rotateSector', turns: 1 };
    case 'summon':
      return { do: 'summon', creature: 'boggart' };
    case 'toughen':
      return { do: 'toughen', amount: 1, tokens: 2 };
    default:
      return { do: kind } as Step;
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
      return (
        <div className="block-row">
          <Select label={t('workshop.block.status')} value={step.status} options={STATUSES} name={(x) => t(`workshop.block.status.${x}`)} onChange={(status) => onChange({ ...step, status })} />
          <NumberIn label={t('workshop.block.turns')} value={step.tokens ?? 0} min={0} max={BLOCK_LIMITS.tokens} onChange={(n) => onChange({ ...step, tokens: n || undefined })} />
        </div>
      );
    case 'dot':
      return (
        <>
          <ExprEditor label={t('workshop.block.dot.amount')} value={step.amount} max={BLOCK_LIMITS.dot} onChange={(amount) => onChange({ ...step, amount })} />
          <NumberIn label={t('workshop.block.turns')} value={step.tokens} min={1} max={BLOCK_LIMITS.tokens} onChange={(tokens) => onChange({ ...step, tokens })} />
        </>
      );
    case 'global':
      return <GlobalEditor step={step} onChange={onChange} />;
    case 'createHex':
      return <Select label={t('workshop.block.hex')} value={step.hex} options={HEX_KINDS} name={(h) => t(`workshop.block.hex.${h}`)} onChange={(hex) => onChange({ ...step, hex })} />;
    case 'discard':
      return <ExprEditor label={t('workshop.block.discard.amount')} value={step.amount} max={BLOCK_LIMITS.small} onChange={(amount) => onChange({ ...step, amount })} />;
    case 'moveTarget':
      return <ExprEditor label={t('workshop.block.push.distance')} value={step.distance} max={BLOCK_LIMITS.push} onChange={(distance) => onChange({ ...step, distance })} />;
    case 'teleportTarget':
    case 'drag':
      return <ExprEditor label={t('workshop.block.teleport.distance')} value={step.distance} max={BLOCK_LIMITS.teleport} onChange={(distance) => onChange({ ...step, distance })} />;
    case 'lifeForMove':
      return <ExprEditor label={t('workshop.block.lifeForMove.amount')} value={step.amount} max={BLOCK_LIMITS.lifeForMove} onChange={(amount) => onChange({ ...step, amount })} />;
    case 'toughen':
      return (
        <div className="block-row">
          <NumberIn label={t('workshop.block.toughen.amount')} value={step.amount} min={1} max={2} onChange={(n) => onChange({ ...step, amount: n as 1 | 2 })} />
          <NumberIn label={t('workshop.block.turns')} value={step.tokens} min={1} max={BLOCK_LIMITS.tokens} onChange={(tokens) => onChange({ ...step, tokens })} />
        </div>
      );
    case 'rotateSector':
      return <NumberIn label={t('workshop.block.turnsRotate')} value={step.turns} min={1} max={3} onChange={(n) => onChange({ ...step, turns: n as 1 | 2 | 3 })} />;
    case 'summon':
      return (
        <Select
          label={t('workshop.block.creature')}
          value={step.creature}
          options={SUMMON_KINDS}
          name={(k) => t(`workshop.block.creature.${k}`)}
          onChange={(creature) => onChange({ ...step, creature })}
        />
      );
    default:
      return null;
  }
}

/** "Add a step": one button that opens the list of steps this target allows; focus moves to the new step. */
function StepPicker({ kinds, disabled, onPick }: { kinds: Step['do'][]; disabled: boolean; onPick: (k: Step['do']) => void }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLSpanElement>(null);
  useDismiss(open, () => setOpen(false), root);
  return (
    <span className="wr-menu" ref={root}>
      <Button size="sm" onClick={() => setOpen(!open)} disabled={disabled} aria-expanded={open}>
        {t('workshop.block.add')}
      </Button>
      {open && (
        <div className="wr-menu-pop tall" role="group" aria-label={t('workshop.block.pick')}>
          {kinds.map((k) => (
            <button
              key={k}
              type="button"
              data-value={k}
              onClick={() => {
                setOpen(false);
                onPick(k);
                requestAnimationFrame(() => root.current?.closest('fieldset')?.querySelector<HTMLElement>('li:last-of-type select')?.focus());
              }}
            >
              {t(`workshop.block.do.${k}`)}
            </button>
          ))}
        </div>
      )}
    </span>
  );
}

function StepsEditor({ steps, target, counter, depth, onChange, label: text }: { steps: Step[]; target: TargetSpec; counter: boolean; depth: number; onChange: (s: Step[]) => void; label: string }) {
  // v2 steps (damage over time) come to the editor with 4.9
  const kinds = STEP_KINDS.filter((k) => stepFits(k, target.kind) && (k !== 'cancelFrame' || counter) && ((k !== 'if' && k !== 'rollTable') || depth < BLOCK_LIMITS.ifDepth));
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
                value={s.do as Step['do']}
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
            {s.do === 'rollTable' && (
              <div className="block-if">
                {s.rows.map((row, k) => (
                  <StepsEditor
                    key={k}
                    label={t('workshop.block.rollRow', { n: k + 1 })}
                    steps={row}
                    target={target}
                    counter={counter}
                    depth={depth + 1}
                    onChange={(r) => set(i, { ...s, rows: s.rows.map((x, j) => (j === k ? r : x)) })}
                  />
                ))}
                <Button size="sm" onClick={() => set(i, { ...s, rows: [...s.rows, [newStep('damage')]] })} disabled={s.rows.length >= BLOCK_LIMITS.rollRows}>
                  {t('workshop.block.addRollRow')}
                </Button>
                <Button size="sm" onClick={() => set(i, { ...s, rows: s.rows.slice(0, -1) })} disabled={s.rows.length <= 1}>
                  {t('workshop.block.removeRollRow')}
                </Button>
              </div>
            )}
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
      <StepPicker
        kinds={kinds}
        disabled={steps.length >= BLOCK_LIMITS.steps || target.kind === 'board' || target.kind === 'sector' || target.kind === 'seam'}
        onPick={(k) => onChange([...steps, newStep(k)])}
      />
    </fieldset>
  );
}

/** A default target of a kind. */
function newTarget(kind: TargetSpec['kind']): TargetSpec {
  return kind === 'self' || kind === 'board' || kind === 'sector' || kind === 'seam'
    ? { kind }
    : kind === 'frame'
      ? { kind, of: 'any' }
      : kind === 'edge'
        ? { kind, range: 'los', is: 'open' }
        : kind === 'area'
          ? { kind, shape: 'losWizards' }
          : { kind, range: 'los' };
}

function TargetEditor({ value, counter, board, onChange }: { value: TargetSpec; counter: boolean; board: boolean; onChange: (t: TargetSpec) => void }) {
  const kinds = TARGET_KINDS.filter((k) => ((k !== 'board' && k !== 'sector' && k !== 'seam') || board) && (k === 'frame') === counter);
  return (
    <fieldset className="block-target">
      <legend>{t('workshop.block.target')}</legend>
      <div className="block-row">
        <Select label={t('workshop.block.target.kind')} value={value.kind} options={kinds} name={(k) => t(`workshop.block.target.${k}`)} onChange={(k) => onChange(newTarget(k))} />
        {'range' in value && <Pick label={t('workshop.field.range')} value={value.range} options={RANGES} name={(r) => label('range', r)} onChange={(range) => onChange({ ...value, range })} />}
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
        {value.kind === 'area' && (
          <>
            <Select label={t('workshop.block.area')} value={value.shape} options={AREA_SHAPES} name={(x) => t(`workshop.block.area.${x}`)} onChange={(shape) => onChange({ ...value, shape })} />
            <Select
              label={t('workshop.block.who')}
              value={value.others === false ? 'you' : 'others'}
              options={['others', 'you'] as const}
              name={(x) => t(`workshop.block.areaWho.${x}`)}
              onChange={(x) => onChange({ ...value, others: x === 'you' ? false : undefined })}
            />
          </>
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
                  : target.kind === 'board'
                    ? 'global'
                    : target.kind === 'sector'
                      ? 'rotateSector'
                      : target.kind === 'seam'
                        ? 'closeSeam'
                        : 'damage',
        ),
      ];
}

export default function AbilityEditor({
  ability,
  counter,
  board = !counter,
  part = 'both',
  onChange,
}: {
  ability: Ability;
  counter: boolean;
  board?: boolean;
  part?: 'target' | 'steps' | 'both';
  onChange: (a: Ability) => void;
}) {
  return (
    <>
      {part !== 'steps' && <TargetEditor value={ability.target} counter={counter} board={board} onChange={(target) => onChange({ target, steps: refit(ability.steps, target, counter) })} />}
      {part !== 'target' && (
        <StepsEditor label={t('workshop.block.steps')} steps={ability.steps} target={ability.target} counter={counter} depth={0} onChange={(steps) => onChange({ ...ability, steps })} />
      )}
    </>
  );
}

/** A global effect's rules (up to two) and its one-off effects as it starts (up to two). */
function GlobalEditor({ step, onChange }: { step: Extract<Step, { do: 'global' }>; onChange: (s: Step) => void }) {
  const newRule = (k: (typeof GLOBAL_RULE_KINDS)[number]): GlobalRuleSpec =>
    k === 'losMax' ? { rule: k, squares: 1 } : k === 'noPickUp' ? { rule: k } : k === 'blockTrait' ? { rule: k, trait: 'Fire' } : { rule: k, stat: 'speed', add: -1 };
  const setRule = (i: number, r: GlobalRuleSpec) => onChange({ ...step, rules: step.rules.map((x, j) => (j === i ? r : x)) });
  const once = step.onCast ?? [];
  const setOnce = (list: GlobalOnCast[]) => onChange({ ...step, onCast: list.length ? list : undefined });
  return (
    <>
      <fieldset className="block-expr">
        <legend>{t('workshop.block.global.rules')}</legend>
        {step.rules.map((r, i) => (
          <div key={i} className="block-row">
            <Select
              label={t('workshop.block.global.rule', { n: i + 1 })}
              value={r.rule}
              options={GLOBAL_RULE_KINDS}
              name={(k) => t(`workshop.block.global.${k}`)}
              onChange={(k) => setRule(i, newRule(k))}
            />
            {r.rule === 'losMax' && <NumberIn label={t('workshop.block.global.squares')} value={r.squares} min={1} max={3} onChange={(n) => setRule(i, { ...r, squares: n as 1 | 2 | 3 })} />}
            {r.rule === 'blockTrait' && <Select label={t('workshop.field.traits')} value={r.trait} options={TRAITS} name={traitName} onChange={(trait) => setRule(i, { ...r, trait })} />}
            {r.rule === 'stat' && (
              <>
                <Select label={t('workshop.block.global.stat')} value={r.stat} options={GLOBAL_STATS} name={(x) => t(`workshop.block.stat.${x}`)} onChange={(stat) => setRule(i, { ...r, stat })} />
                <NumberIn label={t('workshop.block.expr.add')} value={r.add} min={-2} max={2} onChange={(add) => add && setRule(i, { ...r, add })} />
              </>
            )}
            <IconButton
              onClick={() => onChange({ ...step, rules: step.rules.filter((_, j) => j !== i) })}
              disabled={step.rules.length === 1}
              label={t('workshop.block.global.removeRule', { n: i + 1 })}
              icon="✕"
            />
          </div>
        ))}
        <Button size="sm" onClick={() => onChange({ ...step, rules: [...step.rules, newRule('noPickUp')] })} disabled={step.rules.length >= BLOCK_LIMITS.globalRules}>
          {t('workshop.block.global.addRule')}
        </Button>
      </fieldset>
      <fieldset className="block-expr">
        <legend>{t('workshop.block.global.onCast')}</legend>
        {once.map((o, i) => (
          <div key={i} className="block-row">
            <Select
              label={t('workshop.block.global.once', { n: i + 1 })}
              value={o.do}
              options={['dropAll', 'endTrait'] as const}
              name={(k) => t(`workshop.block.global.${k}`)}
              onChange={(k) => setOnce(once.map((x, j) => (j === i ? (k === 'dropAll' ? { do: k } : { do: k, trait: 'Fire' }) : x)))}
            />
            {o.do === 'endTrait' && (
              <Select
                label={t('workshop.field.traits')}
                value={o.trait}
                options={TRAITS}
                name={traitName}
                onChange={(trait) => setOnce(once.map((x, j) => (j === i ? { do: 'endTrait', trait } : x)))}
              />
            )}
            <IconButton onClick={() => setOnce(once.filter((_, j) => j !== i))} label={t('workshop.block.global.removeOnce', { n: i + 1 })} icon="✕" />
          </div>
        ))}
        <Button size="sm" onClick={() => setOnce([...once, { do: 'dropAll' }])} disabled={once.length >= BLOCK_LIMITS.globalRules}>
          {t('workshop.block.global.addOnce')}
        </Button>
      </fieldset>
    </>
  );
}

/** An item: what carrying it changes (up to three stats) and up to two uses while carried. */
export function ItemEditor({ item, onChange }: { item: ItemBlocks; onChange: (i: ItemBlocks) => void }) {
  const mods = item.modifiers ?? [];
  const uses = item.uses ?? [];
  const stats = Object.keys(ITEM_STATS) as ItemStat[];
  const setMods = (m: typeof mods) => onChange({ ...item, modifiers: m.length ? m : undefined });
  const setUses = (u: Ability[]) => onChange({ ...item, uses: u.length ? u : undefined });
  return (
    <>
      <fieldset className="block-steps">
        <legend>{t('workshop.block.item.carry')}</legend>
        {mods.map((x, i) => {
          const [min, max] = ITEM_STATS[x.stat];
          return (
            <div key={i} className="block-row">
              <Select
                label={t('workshop.block.item.stat', { n: i + 1 })}
                value={x.stat}
                options={stats}
                name={(k) => t(`workshop.block.stat.${k}`)}
                onChange={(stat) => setMods(mods.map((y, j) => (j === i ? { stat, add: ITEM_STATS[stat][1] } : y)))}
              />
              <NumberIn label={t('workshop.block.expr.add')} value={x.add} min={min} max={max} onChange={(add) => add && setMods(mods.map((y, j) => (j === i ? { ...y, add } : y)))} />
              <IconButton onClick={() => setMods(mods.filter((_, j) => j !== i))} label={t('workshop.block.item.removeStat', { n: i + 1 })} icon="✕" />
            </div>
          );
        })}
        <Button size="sm" onClick={() => setMods([...mods, { stat: stats.find((k) => !mods.some((m) => m.stat === k)) ?? 'speed', add: 1 }])} disabled={mods.length >= BLOCK_LIMITS.modifiers}>
          {t('workshop.block.item.addStat')}
        </Button>
      </fieldset>
      {uses.map((a, i) => (
        <fieldset key={i} className="block-steps">
          <legend>{t('workshop.block.item.use', { n: i + 1 })}</legend>
          <AbilityEditor ability={a} counter={false} board={false} onChange={(x) => setUses(uses.map((y, j) => (j === i ? x : y)))} />
          <Button size="sm" onClick={() => setUses(uses.filter((_, j) => j !== i))}>
            {t('workshop.block.item.removeUse', { n: i + 1 })}
          </Button>
        </fieldset>
      ))}
      <Button
        size="sm"
        onClick={() => setUses([...uses, { target: { kind: 'wizardOrObject', range: 'los' }, steps: [{ do: 'damage', amount: 2, physical: true }] }])}
        disabled={uses.length >= BLOCK_LIMITS.uses}
      >
        {t('workshop.block.item.addUse')}
      </Button>
    </>
  );
}

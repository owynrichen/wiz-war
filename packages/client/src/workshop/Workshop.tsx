// The Card Workshop (specs/012-card-creator, phase 1): clone a card, change its name, text, art, copies and numbers,
// see it drawn live, and try it against the AI in a local sandbox. Loaded lazily (App.tsx), never on the first screen.
import { lazy, Suspense, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ALL_CARDS,
  BUILTIN_PARAMS,
  cloneCard,
  DURATIONS,
  LIMITS,
  newCustomId,
  powerWarning,
  packUsesExpansions,
  rangeOf,
  SCHOOLS,
  TRAITS,
  CUSTOM_EXTRA_TRAITS,
  validateCustomCard,
  type BlocksBehavior,
  type CustomCard,
  type CustomIssue,
} from '@wizwar/engine';
import { blankBehavior } from './blankBehavior';
import { CardFace } from '../CardFace';
import { cardName, formatList, label, registerMessages, t, traitName } from '../i18n';
import { Loading, Button, Panel, Tabs } from '../ui';
import { usePhone } from '../usePhone';
import { deleteDraft, listDrafts, saveDraft, type Draft } from './drafts';
import { generatedText, showCard } from './customCards';
import enWorkshop from '../../../../data/locales/en.workshop.json';
import './workshop.css';

registerMessages(enWorkshop as Record<string, string>);

const Sandbox = lazy(() => import('./Sandbox'));
// sharing and importing (phase 3)
const ShareDialog = lazy(() => import('../packs/ShareDialog'));
const ImportDialog = lazy(() => import('../packs/ImportDialog'));
// the block editor is only needed for cards built from blocks
const AbilityEditor = lazy(() => import('./BlockEditor'));
// the look in play and the art picker (specs/016-workshop-improvements WS-3)
const FxPicker = lazy(() => import('./FxPicker'));
const FxPreview = lazy(() => import('./FxPicker').then((x) => ({ default: x.FxPreview })));
const ArtPicker = lazy(() => import('./FxPicker').then((x) => ({ default: x.ArtPicker })));
const ItemEditor = lazy(() => import('./BlockEditor').then((x) => ({ default: x.ItemEditor })));

/** Base cards to clone: one per name (cards shared by several schools are one behaviour), in school order. */
function baseCards() {
  const seen = new Set<string>();
  return ALL_CARDS.filter((d) => !seen.has(d.name) && seen.add(d.name));
}

/** The card with its look in play, or without one when nothing is chosen. */
function withFx(c: CustomCard, fx: CustomCard['fx']): CustomCard {
  const { fx: _old, ...rest } = c;
  return fx ? { ...rest, fx } : rest;
}

const schoolName = (s: string) => t(`school.${s}`);

/** A card with a new building-block behaviour: its range icon follows the target. */
function withBehavior(c: CustomCard, b: BlocksBehavior): CustomCard {
  const a = b.cast ?? b.counter ?? b.item?.uses?.[0];
  const range = a ? rangeOf(a.target) : b.item ? 'caster' : c.range;
  // a global effect is a temporary Global spell (the rules ask for both)
  const global = b.cast?.target.kind === 'board';
  const traits = global && !c.traits.includes('Global') ? [...c.traits, 'Global'] : c.traits;
  return { ...c, behavior: b, range, ranges: range ? [range] : [], traits, ...(global ? { duration: 'temporary' as const } : {}) };
}

/** A new card from blank: an attack built from blocks. */
function blankCard(name: string): CustomCard {
  return withBehavior(
    {
      schema: 'wizwar-card@1',
      id: newCustomId(),
      name,
      look: { school: 'Elemental', illustration: 'Fireball' },
      type: 'attack',
      types: ['attack'],
      range: 'los',
      ranges: ['los'],
      duration: 'instant',
      traits: [],
      energyValue: null,
      copies: 2,
      text: '',
      behavior: blankBehavior('attack'),
    },
    blankBehavior('attack'),
  );
}
/** Rules text as plain words: inline icons by their names. */
const plain = (text: string) => text.replace(/\{icon:([a-z]+)\}/g, (_, r: string) => label('range', r));

/** An issue as a sentence: its field, then the problem. */
export function issueText(i: CustomIssue): string {
  const step = /\.steps\.(\d+)/.exec(i.field);
  const field = i.field.startsWith('params.')
    ? t(`workshop.param.${i.field.slice(7)}`)
    : step
      ? t('workshop.block.step', { n: Number(step[1]) + 1 })
      : i.field.endsWith('.target')
        ? t('workshop.block.target')
        : t(`workshop.field.${i.field.split('.')[0]}`);
  const p = i.params ?? {};
  const params = { ...p, ...(p.step ? { step: t(`workshop.block.do.${p.step}`) } : {}), ...(p.target ? { target: t(`workshop.block.target.${p.target}`) } : {}) };
  return t('workshop.issue', { field, problem: t(`workshop.issue.${i.key}`, params) });
}

export default function Workshop({ onClose }: { onClose: () => void }) {
  const [drafts, setDrafts] = useState<Draft[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [browsing, setBrowsing] = useState(false);
  const [tab, setTab] = useState<'cards' | 'edit' | 'preview'>('cards');
  const [sandbox, setSandbox] = useState<CustomCard | null>(null);
  // a share link (/?cards=CODE) opens the import with its code
  const [dialog, setDialog] = useState<{ kind: 'share' } | { kind: 'import'; code?: string } | null>(() => {
    const code = new URLSearchParams(location.search).get('cards');
    return code ? { kind: 'import', code } : null;
  });
  const phone = usePhone();
  useEffect(() => {
    void listDrafts().then((d) => {
      d.forEach((x) => showCard(x.card));
      setDrafts(d);
      setSelected((s) => s ?? d[0]?.card.id ?? null);
      if (!d.length) setBrowsing(true);
    });
  }, []);
  const card = drafts?.find((d) => d.card.id === selected)?.card ?? null;
  const issues = useMemo(() => (card ? validateCustomCard(card) : []), [card]);

  // edits show at once and are saved shortly after the last change
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const update = (next: CustomCard) => {
    showCard(next);
    setDrafts((ds) => (ds ?? []).map((d) => (d.card.id === next.id ? { card: next, updatedAt: Date.now() } : d)));
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => void saveDraft(next), 300);
  };
  useEffect(() => () => void (saveTimer.current && clearTimeout(saveTimer.current)), []);

  const create = async (c: CustomCard) => {
    showCard(c);
    const d = await saveDraft(c);
    setDrafts((ds) => [d, ...(ds ?? [])]);
    setSelected(c.id);
    setBrowsing(false);
    setTab('edit');
  };
  const clone = (baseId: string) => create(cloneCard(baseId, newCustomId(), t('workshop.copyName', { name: cardName(baseId) }).slice(0, LIMITS.name)));
  const remove = async (id: string) => {
    await deleteDraft(id);
    setDrafts((ds) => (ds ?? []).filter((d) => d.card.id !== id));
    setSelected(null);
    setTab('cards');
  };

  if (sandbox)
    return (
      <Suspense fallback={<Loading label={t('workshop.sandbox.opening')} />}>
        <Sandbox card={sandbox} onBack={() => setSandbox(null)} />
      </Suspense>
    );

  const list = (
    <Panel as="section" className="workshop-list" aria-labelledby="workshop-drafts">
      <h2 id="workshop-drafts">{t('workshop.drafts')}</h2>
      <Button pressed={browsing} onClick={() => (setBrowsing(true), setTab('edit'))}>
        {t('workshop.clone')}
      </Button>
      <Button onClick={() => void create(blankCard(t('workshop.newName')))}>{t('workshop.new')}</Button>
      <Button onClick={() => setDialog({ kind: 'share' })} disabled={!drafts?.length}>
        {t('workshop.share')}
      </Button>
      <Button onClick={() => setDialog({ kind: 'import' })}>{t('workshop.import')}</Button>
      {drafts && !drafts.length && <p className="muted">{t('workshop.noDrafts')}</p>}
      <ul className="workshop-drafts">
        {drafts?.map((d) => (
          <li key={d.card.id}>
            <button
              className={`workshop-draft ${d.card.id === selected && !browsing ? 'on' : ''}`}
              aria-current={d.card.id === selected && !browsing ? 'true' : undefined}
              onClick={() => (setSelected(d.card.id), setBrowsing(false), setTab('edit'))}
            >
              <CardFace defId={d.card.id} width={56} decorative lazy version={d.updatedAt} />
              <span>
                <bdi>{d.card.name || t('workshop.unnamed')}</bdi>
                {d.card.clonedFrom && <small className="muted">{t('workshop.variantOf', { name: cardName(d.card.clonedFrom) })}</small>}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Panel>
  );
  const middle = browsing || !card ? <CloneBrowser onPick={clone} /> : <Editor card={card} issues={issues} onChange={update} onDelete={() => void remove(card.id)} onTry={() => setSandbox(card)} />;
  const preview = card && !browsing ? <Preview card={card} issues={issues} version={drafts?.find((d) => d.card.id === card.id)?.updatedAt ?? 0} /> : null;

  return (
    <main className={`workshop ${phone ? 'phone' : ''}`} aria-labelledby="workshop-title">
      {dialog && (
        <Suspense fallback={null}>
          {dialog.kind === 'share' ? (
            <ShareDialog cards={(drafts ?? []).map((d) => d.card)} current={selected} onClose={() => setDialog(null)} />
          ) : (
            <ImportDialog
              initialCode={dialog.code}
              onAdded={(added) => {
                added.forEach((d) => showCard(d.card));
                setDrafts((ds) => [...added, ...(ds ?? [])]);
                setSelected(added[0]?.card.id ?? null);
                setBrowsing(false);
              }}
              onClose={() => {
                setDialog(null);
                if (location.search.includes('cards=')) history.replaceState(null, '', '/workshop');
              }}
            />
          )}
        </Suspense>
      )}
      <header className="workshop-bar">
        <Button onClick={onClose}>{t('workshop.back')}</Button>
        <h1 id="workshop-title">{t('workshop.title')}</h1>
      </header>
      {phone ? (
        <Tabs
          label={t('workshop.title')}
          selected={tab}
          onSelect={(id) => setTab(id as typeof tab)}
          items={[
            { id: 'cards', label: t('workshop.tab.cards'), content: list },
            { id: 'edit', label: t('workshop.tab.edit'), content: middle },
            { id: 'preview', label: t('workshop.tab.preview'), disabled: !preview, content: preview },
          ]}
        />
      ) : (
        <div className="workshop-cols">
          {list}
          {middle}
          {preview && <aside className="workshop-preview-col">{preview}</aside>}
        </div>
      )}
    </main>
  );
}

function CloneBrowser({ onPick }: { onPick: (defId: string) => void }) {
  const [query, setQuery] = useState('');
  const q = query.trim().toLocaleLowerCase();
  const cards = baseCards().filter((d) => !q || cardName(d.id).toLocaleLowerCase().includes(q) || schoolName(d.school).toLocaleLowerCase().includes(q));
  const searchId = useId();
  return (
    <Panel as="section" className="workshop-browse" aria-labelledby="workshop-browse-title">
      <h2 id="workshop-browse-title">{t('workshop.browse.title')}</h2>
      <p className="muted">{t('workshop.browse.help')}</p>
      <label htmlFor={searchId}>{t('workshop.browse.search')}</label>
      <input id={searchId} type="search" value={query} onChange={(e) => setQuery(e.target.value)} />
      <ul className="workshop-grid">
        {cards.map((d) => (
          <li key={d.id}>
            <button className="workshop-pick" onClick={() => onPick(d.id)} aria-label={t('workshop.browse.cloneCard', { name: cardName(d.id), school: schoolName(d.school) })}>
              <CardFace defId={d.id} width={110} decorative lazy />
              <span>{cardName(d.id)}</span>
            </button>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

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

function Editor({ card, issues, onChange, onDelete, onTry }: { card: CustomCard; issues: CustomIssue[]; onChange: (c: CustomCard) => void; onDelete: () => void; onTry: () => void }) {
  const err = (field: string) => {
    const i = issues.find((x) => x.field === field);
    return i ? t(`workshop.issue.${i.key}`, i.params) : undefined;
  };
  const set = (patch: Partial<CustomCard>) => onChange({ ...card, ...patch });
  const b = card.behavior;
  const params = b.kind === 'builtin' ? (BUILTIN_PARAMS[b.of] ?? []) : [];
  const generated = plain(generatedText(card));
  const [confirm, setConfirm] = useState(false);
  const blocks = b.kind === 'blocks' ? b : null;
  const blockType = card.type === 'counter' ? 'counter' : card.type === 'neutral' ? 'neutral' : card.type === 'item' ? 'item' : 'attack';
  return (
    <Panel as="section" className="workshop-editor" aria-labelledby="workshop-editor-title">
      <h2 id="workshop-editor-title">{t('workshop.editor.title')}</h2>
      {blocks && <p className="muted">{t('workshop.editor.blocks')}</p>}
      {card.clonedFrom && <p className="muted">{t(b.kind === 'builtin' ? 'workshop.editor.sealed' : 'workshop.editor.energy', { name: cardName(card.clonedFrom) })}</p>}
      <Field label={t('workshop.field.name')} error={err('name')} hint={t('workshop.chars', { n: card.name.length, max: LIMITS.name })}>
        {(id, d) => <input id={id} dir="auto" maxLength={LIMITS.name} value={card.name} aria-describedby={d} aria-invalid={!!err('name')} onChange={(e) => set({ name: e.target.value })} />}
      </Field>
      {card.type !== 'energy' && (
        <Field label={t('workshop.field.text')} error={err('text')} hint={card.text.trim() ? t('workshop.chars', { n: card.text.length, max: LIMITS.text }) : t('workshop.text.generatedHint')}>
          {(id, d) => (
            <>
              <textarea id={id} dir="auto" rows={5} maxLength={LIMITS.text} value={card.text} placeholder={generated} aria-describedby={d} onChange={(e) => set({ text: e.target.value })} />
              <Button size="sm" onClick={() => set({ text: '' })} disabled={!card.text}>
                {t('workshop.text.writeForMe')}
              </Button>
            </>
          )}
        </Field>
      )}
      {blocks && (
        <>
          <Field label={t('workshop.field.type')}>
            {(id) => (
              <select
                id={id}
                value={blockType}
                onChange={(e) => {
                  const type = e.target.value as 'attack' | 'neutral' | 'counter' | 'item';
                  onChange(withBehavior({ ...card, type, types: [type], ...(type === 'item' ? { duration: 'permanent' as const } : {}) }, blankBehavior(type)));
                }}
              >
                {(['attack', 'neutral', 'counter', 'item'] as const).map((x) => (
                  <option key={x} value={x}>
                    {label('type', x)}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label={t('workshop.field.duration')}>
            {(id) => (
              <select id={id} value={card.duration ?? 'instant'} onChange={(e) => set({ duration: e.target.value as CustomCard['duration'] })}>
                {DURATIONS.map((x) => (
                  <option key={x} value={x}>
                    {label('duration', x)}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <fieldset className="workshop-traits">
            <legend>{t('workshop.field.traits')}</legend>
            {[...TRAITS, ...(card.type === 'item' ? CUSTOM_EXTRA_TRAITS : [])].map((x) => (
              <label key={x}>
                <input type="checkbox" checked={card.traits.includes(x)} onChange={(e) => set({ traits: e.target.checked ? [...card.traits, x] : card.traits.filter((y) => y !== x) })} />{' '}
                {traitName(x)}
              </label>
            ))}
            {card.type === 'attack' && (
              <label>
                <input
                  type="checkbox"
                  checked={(card.types as string[]).includes('creatureAttack')}
                  onChange={(e) => set({ types: (e.target.checked ? ['attack', 'creatureAttack'] : ['attack']) as CustomCard['types'] })}
                />{' '}
                {t('workshop.field.creatureAttack')}
              </label>
            )}
          </fieldset>
          <Suspense fallback={<Loading variant="inline" label={t('workshop.block.loading')} />}>
            {blocks.cast && <AbilityEditor ability={blocks.cast} counter={false} onChange={(cast) => onChange(withBehavior(card, { ...blocks, cast }))} />}
            {blocks.counter && <AbilityEditor ability={blocks.counter} counter onChange={(counter) => onChange(withBehavior(card, { ...blocks, counter }))} />}
            {blocks.item && <ItemEditor item={blocks.item} onChange={(item) => onChange(withBehavior(card, { ...blocks, item }))} />}
          </Suspense>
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
        <Field label={t('workshop.field.energyKind')} error={err('energyKind')}>
          {(id) => (
            <select
              id={id}
              value={card.energyKind ?? 'plain'}
              onChange={(e) => {
                const k = e.target.value === 'plain' ? undefined : (e.target.value as 'random' | 'flash');
                set({ energyKind: k, ...(k === 'random' ? { energyValue: Math.min(card.energyValue ?? 1, LIMITS.randomBonus) } : {}) });
              }}
            >
              {(['plain', 'random', 'flash'] as const).map((x) => (
                <option key={x} value={x}>
                  {t(`workshop.energyKind.${x}`)}
                </option>
              ))}
            </select>
          )}
        </Field>
      )}
      <Field label={t('workshop.field.copies')} error={err('copies')}>
        {(id, d) => <Stepper id={id} describedBy={d} value={card.copies} min={1} max={LIMITS.copies} onChange={(n) => set({ copies: n })} />}
      </Field>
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
      {card.type !== 'energy' && (
        <Suspense fallback={<Loading variant="inline" />}>
          <FxPicker card={card} onChange={(fx) => onChange(withFx(card, fx))} onSuggestArt={(illustration) => set({ look: { ...card.look, illustration } })} />
        </Suspense>
      )}
      {issues
        .filter((i) => i.field.startsWith('fx'))
        .map((i) => (
          <p key={i.field} className="workshop-error">
            {issueText(i)}
          </p>
        ))}
      <div className="workshop-generate">
        <Button size="sm" disabled title={t('workshop.art.generateSoon')}>
          {t('workshop.art.generate')}
        </Button>
      </div>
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
      <div className="workshop-actions">
        <Button onClick={onTry} disabled={issues.length > 0}>
          {t('workshop.try')}
        </Button>
        {confirm ? (
          <>
            <Button onClick={onDelete}>{t('workshop.delete.confirm')}</Button>
            <Button onClick={() => setConfirm(false)}>{t('workshop.delete.cancel')}</Button>
          </>
        ) : (
          <Button onClick={() => setConfirm(true)}>{t('workshop.delete')}</Button>
        )}
      </div>
    </Panel>
  );
}

function Preview({ card, issues, version }: { card: CustomCard; issues: CustomIssue[]; version: number }) {
  const phone = usePhone();
  const text = card.text.trim() ? card.text : plain(generatedText(card));
  const power = card.behavior.kind === 'blocks' ? powerWarning(card.behavior) : null;
  // the steps' expansions, and the Relic trait, creature attacks and random or flash energy
  const needs = packUsesExpansions({ cards: [card] });
  return (
    <Panel as="section" className="workshop-preview" aria-labelledby="workshop-preview-title">
      <h2 id="workshop-preview-title">{t('workshop.preview')}</h2>
      <CardFace defId={card.id} width={phone ? 260 : 300} version={version} />
      <p className="workshop-preview-text" dir="auto">
        {text}
      </p>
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
      <div role="status" aria-live="polite" className="workshop-issues">
        {issues.length ? (
          <ul>
            {issues.map((i) => (
              <li key={`${i.field}:${i.key}`}>{issueText(i)}</li>
            ))}
          </ul>
        ) : (
          <p className="muted">{t('workshop.valid')}</p>
        )}
      </div>
      {card.type !== 'energy' && (
        <Suspense fallback={<Loading variant="inline" />}>
          <FxPreview card={card} version={version} />
        </Suspense>
      )}
    </Panel>
  );
}

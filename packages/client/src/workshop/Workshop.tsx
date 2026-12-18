// The Card Workshop (specs/012-card-creator, phase 1): clone a card, change its name, text, art, copies and numbers,
// see it drawn live, and try it against the AI in a local sandbox. Loaded lazily (App.tsx), never on the first screen.
import { lazy, Suspense, useEffect, useId, useMemo, useRef, useState } from 'react';
import { ALL_CARDS, cloneCard, LIMITS, newCustomId, powerWarning, packUsesExpansions, validateCustomCard, type CustomCard, type CustomIssue } from '@wizwar/engine';
import { blankCard, plain } from './cardEdit';
import { issueText } from './issueText';
import { CardFace } from '../CardFace';
import { cardName, formatList, registerMessages, t } from '../i18n';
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
// the look in play and the art picker (specs/016-workshop-improvements WS-3)
const FxPreview = lazy(() => import('./FxPicker').then((x) => ({ default: x.FxPreview })));
const Editor = lazy(() => import('./Editor'));

/** Base cards to clone: one per name (cards shared by several schools are one behaviour), in school order. */
function baseCards() {
  const seen = new Set<string>();
  return ALL_CARDS.filter((d) => !seen.has(d.name) && seen.add(d.name));
}

const schoolName = (s: string) => t(`school.${s}`);

export { issueText };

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
  const middle =
    browsing || !card ? (
      <CloneBrowser onPick={clone} />
    ) : (
      <Suspense fallback={<Loading label={t('workshop.block.loading')} />}>
        <Editor card={card} issues={issues} onChange={update} onDelete={() => void remove(card.id)} onTry={() => setSandbox(card)} />
      </Suspense>
    );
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

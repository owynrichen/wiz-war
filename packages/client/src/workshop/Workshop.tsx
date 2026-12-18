// The Card Workshop (specs/012-card-creator, phase 1): clone a card, change its name, text, art, copies and numbers,
// see it drawn live, and try it against the AI in a local sandbox. Loaded lazily (App.tsx), never on the first screen.
import { lazy, Suspense, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { ALL_CARDS, cloneCard, LIMITS, newCustomId, powerWarning, packUsesExpansions, validateCustomCard, type CustomCard, type CustomIssue } from '@wizwar/engine';
import { blankCard, plain } from './cardEdit';
import { issueText } from './issueText';
import { CardFace } from '../CardFace';
import { cardName, formatList, registerMessages, t } from '../i18n';
import { Button, Dialog, IconButton, Loading, Panel } from '../ui';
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
  const [sheet, setSheet] = useState<'cards' | 'preview' | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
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
  };
  const clone = (baseId: string) => create(cloneCard(baseId, newCustomId(), t('workshop.copyName', { name: cardName(baseId) }).slice(0, LIMITS.name)));
  const remove = async (id: string) => {
    await deleteDraft(id);
    setDrafts((ds) => (ds ?? []).filter((d) => d.card.id !== id));
    setSelected(null);
  };
  const duplicate = (c: CustomCard) => create({ ...c, id: newCustomId(), name: t('workshop.duplicateName', { name: c.name }).slice(0, LIMITS.name) });

  if (sandbox)
    return (
      <Suspense fallback={<Loading label={t('workshop.sandbox.opening')} />}>
        <Sandbox card={sandbox} onBack={() => setSandbox(null)} />
      </Suspense>
    );

  const version = (id: string) => drafts?.find((d) => d.card.id === id)?.updatedAt ?? 0;
  const pick = (id: string) => (setSelected(id), setBrowsing(false), setSheet(null));
  const add = (close: () => void) => (
    <>
      <button className={phone ? 'chip wr-chip' : undefined} onClick={() => (close(), setSheet(null), void create(blankCard(t('workshop.newName'))))}>
        {t('workshop.new')}
      </button>
      <button className={phone ? 'chip wr-chip' : undefined} onClick={() => (close(), setSheet(null), setBrowsing(true))}>
        {t('workshop.clone')}
      </button>
      <button className={phone ? 'chip wr-chip' : undefined} onClick={() => (close(), setDialog({ kind: 'import' }))}>
        {t('workshop.import')}
      </button>
    </>
  );
  const list = (
    <Panel as="section" className="workshop-list" aria-labelledby="workshop-drafts">
      <div className="wr-listhead">
        <h2 id="workshop-drafts">{t('workshop.drafts')}</h2>
        {phone ? (
          <div className="wr-chips">{add(() => {})}</div>
        ) : (
          <Menu label={t('workshop.add')} icon="+">
            {add}
          </Menu>
        )}
      </div>
      {drafts && !drafts.length && <p className="muted">{t('workshop.noDrafts')}</p>}
      <ul className="workshop-drafts">
        {drafts?.map((d) => (
          <li key={d.card.id}>
            <button
              className={`workshop-draft ${d.card.id === selected && !browsing ? 'on' : ''}`}
              aria-current={d.card.id === selected && !browsing ? 'true' : undefined}
              onClick={() => pick(d.card.id)}
            >
              <CardFace defId={d.card.id} width={40} decorative lazy version={d.updatedAt} />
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
      <CloneBrowser onPick={clone} onBlank={() => void create(blankCard(t('workshop.newName')))} />
    ) : (
      <Suspense fallback={<Loading label={t('workshop.block.loading')} />}>
        <Editor card={card} issues={issues} onChange={update} />
      </Suspense>
    );
  const preview = card && !browsing ? <Preview card={card} issues={issues} version={version(card.id)} /> : null;
  const editing = !!card && !browsing;
  const status = issues.length ? t('workshop.status.problems', { n: issues.length }) : t('workshop.status.ready');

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
      <Dialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title={t('workshop.delete.title')}
        actions={
          <>
            <Button size="sm" onClick={() => setConfirmDelete(false)}>
              {t('workshop.delete.cancel')}
            </Button>
            <Button size="sm" onClick={() => (setConfirmDelete(false), card && void remove(card.id))}>
              {t('workshop.delete.confirm')}
            </Button>
          </>
        }
      >
        <p>{t('workshop.delete.body', { name: card?.name ?? '' })}</p>
      </Dialog>
      <header className="workshop-bar">
        <IconButton icon="‹" label={t('workshop.back')} onClick={onClose} />
        <h1 id="workshop-title">{t('workshop.title')}</h1>
        {phone && <IconButton icon="☰" label={t('workshop.cards.open')} onClick={() => setSheet('cards')} />}
      </header>
      {phone && editing && card && (
        <div className="wr-mini">
          <CardFace defId={card.id} width={40} decorative lazy version={version(card.id)} />
          <span className="wr-mini-name">
            <b>
              <bdi>{card.name || t('workshop.unnamed')}</bdi>
            </b>
            <small className={issues.length ? 'workshop-error' : undefined}>{status}</small>
          </span>
          <Button size="sm" onClick={() => setSheet('preview')}>
            {t('workshop.preview')}
          </Button>
        </div>
      )}
      {phone && (
        <>
          <Sheet open={sheet === 'cards'} label={t('workshop.drafts')} onClose={() => setSheet(null)}>
            {list}
          </Sheet>
          <Sheet open={sheet === 'preview' && !!preview} label={t('workshop.preview')} onClose={() => setSheet(null)}>
            {preview}
          </Sheet>
        </>
      )}
      <div className={phone ? 'wr-single' : 'workshop-cols'}>
        {!phone && list}
        {middle}
        {!phone && preview && <aside className="workshop-preview-col">{preview}</aside>}
      </div>
      {editing && card && (
        <div className="wr-dock">
          <Button className="primary" onClick={() => setSandbox(card)} disabled={issues.length > 0}>
            {t('workshop.try')}
          </Button>
          <Menu label={t('workshop.moreActions')} icon="⋯" up>
            {(close) => (
              <>
                <button onClick={() => (close(), void duplicate(card))}>{t('workshop.duplicate')}</button>
                <button onClick={() => (close(), setDialog({ kind: 'share' }))}>{t('workshop.share')}</button>
                <button className="wr-danger" onClick={() => (close(), setConfirmDelete(true))}>
                  {t('workshop.delete')}
                </button>
              </>
            )}
          </Menu>
        </div>
      )}
    </main>
  );
}

/** A small disclosure menu: a button with a list of actions under (or over) it; Esc and a tap outside close it. */
function Menu({ label, icon, up, children }: { label: string; icon: string; up?: boolean; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => root.current && !root.current.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      root.current?.querySelector('button')?.focus();
    };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', key);
    return () => (document.removeEventListener('pointerdown', away), document.removeEventListener('keydown', key));
  }, [open]);
  return (
    <span className="wr-menu" ref={root}>
      <IconButton icon={icon} label={label} onClick={() => setOpen(!open)} aria-expanded={open} />
      {open && <div className={`wr-menu-pop ${up ? 'up' : ''}`}>{children(() => setOpen(false))}</div>}
    </span>
  );
}

/** A bottom sheet on the native dialog: the page behind is inert, Esc closes, focus returns where it was. */
function Sheet({ open, label, onClose, children }: { open: boolean; label: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const back = useRef<Element | null>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      back.current = document.activeElement;
      d.showModal();
    } else if (!open && d.open) {
      d.close();
      if (back.current instanceof HTMLElement) back.current.focus();
    }
  }, [open]);
  return (
    <dialog ref={ref} className="wr-sheet" aria-label={label} onCancel={(e) => (e.preventDefault(), onClose())}>
      {open && (
        <>
          <IconButton icon="✕" label={t('common.close')} onClick={onClose} />
          {children}
        </>
      )}
    </dialog>
  );
}

function CloneBrowser({ onPick, onBlank }: { onPick: (defId: string) => void; onBlank: () => void }) {
  const [query, setQuery] = useState('');
  const q = query.trim().toLocaleLowerCase();
  const cards = baseCards().filter((d) => !q || cardName(d.id).toLocaleLowerCase().includes(q) || schoolName(d.school).toLocaleLowerCase().includes(q));
  const searchId = useId();
  return (
    <Panel as="section" className="workshop-browse" aria-labelledby="workshop-browse-title">
      <h2 id="workshop-browse-title">{t('workshop.browse.title')}</h2>
      <p className="muted">{t('workshop.browse.help')}</p>
      <Button size="sm" onClick={onBlank}>
        {t('workshop.new')}
      </Button>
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

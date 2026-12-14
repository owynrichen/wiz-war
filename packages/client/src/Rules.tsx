// In-app rules reference (specs/006-rules-reference): the rules as this app implements them, in sections, with
// search, cross-links between sections and to the Library. Deep links: /rules/<section>.
import { Fragment, lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Loading } from './ui';
import { findEntry } from './libraryData';
import { label, t, traitName } from './i18n';
import { iconUrl, illustrationUrl } from './cardRender';
import {
  CARD_DURATIONS,
  CARD_RANGES,
  CARD_TRAITS,
  CARD_TYPES,
  glossaryIcon,
  headingAlt,
  headingTitle,
  RULES_HEADINGS,
  navigate,
  traitIcon,
  paragraphs,
  parseRulesPath,
  rulesSection,
  searchRules,
  sectionTitle,
  type RulesHeading,
  type RulesSection,
} from './rulesData';
import { usePhone } from './usePhone';
import SectionsJump from './SectionsJump';
import './library.css';
import './referenceScreen.css';
import type { MenuNav } from './Lobby';
// the Overview, Turn and 3D table figures' text and search terms, with this chunk (wiz-war-3e3.4.4)
import './rulesFiguresData';

// the illustrations load after the text (wiz-war-3e3.4.3)
const RulesFigures = lazy(() => import('./RulesFigures'));

export default function Rules({ onClose, nav }: { onClose: () => void; nav?: MenuNav }) {
  const [section, setSection] = useState<RulesSection>(() => parseRulesPath(location.pathname));
  const [query, setQuery] = useState('');
  const phone = usePhone();
  const [searchOpen, setSearchOpen] = useState(false);
  const navRef = useRef<HTMLElement>(null);
  const [hash, setHash] = useState(() => location.hash);
  useEffect(() => {
    const onPop = () => (setSection(parseRulesPath(location.pathname)), setHash(location.hash));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  // a link to one paragraph (/rules/optional#optional-p8, from the match's rules list) scrolls to it
  useEffect(() => {
    const el = hash ? document.getElementById(decodeURIComponent(hash.slice(1))) : null;
    if (el) {
      el.scrollIntoView({ block: 'center' });
      el.focus({ preventScroll: true });
    }
  }, [section, hash]);
  const go = (s: RulesSection) => {
    history.pushState(null, '', `/rules/${s}`);
    setSection(s);
  };
  const found = searchRules(query);
  const def = rulesSection(section);

  return (
    <main className={`library rules ref-screen ${phone ? 'phone' : ''}`}>
      <nav ref={navRef} className="panel library-nav" aria-label={t('rules.sections')}>
        <div className="row spread">
          <h2>{t('rules.title')}</h2>
          <div className="row">
            {nav && (
              <button className="chip library-link" onClick={nav.openLibrary}>
                {t('app.library')}
              </button>
            )}
            <button onClick={onClose}>{t('common.back')}</button>
          </div>
        </div>
        {phone && (
          <div className="row library-phone-controls">
            <label className="small library-phone-section">
              {t('rules.section')}
              <select value={section} onChange={(e) => go(e.target.value as RulesSection)}>
                {found.map((s) => (
                  <option key={s.id} value={s.id}>
                    {sectionTitle(s.id)}
                  </option>
                ))}
                {!found.some((s) => s.id === section) && <option value={section}>{sectionTitle(section)}</option>}
              </select>
            </label>
            <button className="chip" aria-expanded={searchOpen} aria-controls="rules-search" onClick={() => setSearchOpen(!searchOpen)}>
              {t('rules.searchToggle')}
            </button>
          </div>
        )}
        {(!phone || searchOpen || query) && (
          <label id="rules-search" className="small">
            {t('rules.search')}
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('rules.searchHint')} />
          </label>
        )}
        {query && (
          <p className="small muted" role="status">
            {found.length ? t('rules.matches', { n: found.length }) : t('rules.nothing')}
          </p>
        )}
        {!phone && (
          <ul>
            {found.map((s) => (
              <li key={s.id}>
                <a
                  href={`/rules/${s.id}`}
                  className={`menu-item ${s.id === section ? 'on' : ''}`}
                  aria-current={s.id === section ? 'page' : undefined}
                  onClick={(ev) => {
                    ev.preventDefault();
                    go(s.id);
                  }}
                >
                  {sectionTitle(s.id)}
                </a>
              </li>
            ))}
          </ul>
        )}
      </nav>

      <article className="panel rules-body" aria-live="polite">
        <h2>{sectionTitle(section)}</h2>
        {paragraphs(def).map((p, i) => {
          const h = RULES_HEADINGS[section].find((x) => x.at === i + 1);
          return (
            <Fragment key={i}>
              {h && <RulesHeadingView section={section} heading={h} />}
              <p id={`${section}-p${i + 1}`} tabIndex={-1}>
                {p}
              </p>
            </Fragment>
          );
        })}
        <div className="rules-after">
          <Suspense fallback={<Loading variant="inline" />}>
            <RulesFigures section={section} />
          </Suspense>
        </div>
        {section === 'cards' && <CardGlossary />}
        {def.see.length > 0 && (
          <p className="small">
            {t('rules.seeAlso')}{' '}
            {def.see.map((s, i) => (
              <span key={s}>
                {i > 0 && ' · '}
                <a
                  href={`/rules/${s}`}
                  onClick={(ev) => {
                    ev.preventDefault();
                    go(s);
                  }}
                >
                  {sectionTitle(s)}
                </a>
              </span>
            ))}
          </p>
        )}
        {def.library.length > 0 && (
          <p className="small rules-library">
            {t('rules.inLibrary')}{' '}
            {def.library.map((r, i) => (
              <span key={`${r.section}/${r.id}`}>
                {i > 0 && ' · '}
                <a
                  href={`/library/${r.section}/${encodeURIComponent(r.id)}`}
                  onClick={(ev) => {
                    ev.preventDefault();
                    navigate(`/library/${r.section}/${encodeURIComponent(r.id)}`);
                  }}
                >
                  {findEntry(r.section, r.id)?.name ?? r.id}
                </a>
              </span>
            ))}
          </p>
        )}
      </article>
      {phone && <SectionsJump target={navRef} label={t('rules.section')} />}
    </main>
  );
}

/** A sub-heading (anchor #<section>-<id>) and its pictures, beside the text at the inline end. */
function RulesHeadingView({ section, heading: h }: { section: RulesSection; heading: RulesHeading }) {
  const pics = (h.images ?? []).map((img) => ('icon' in img ? { src: iconUrl(img.icon), kind: 'icon' } : { src: illustrationUrl(img.card), kind: 'art' })).filter((x) => x.src);
  return (
    <>
      <h3 id={`${section}-${h.id}`} tabIndex={-1} className="rules-subhead">
        {headingTitle(section, h)}
      </h3>
      {pics.length > 0 && (
        <span className="rules-pics">
          {pics.map((x, i) =>
            x.kind === 'icon' ? (
              <img key={i} className="rules-pic-icon" src={x.src!} alt={i ? '' : headingAlt(section, h)} width={56} height={56} loading="lazy" decoding="async" />
            ) : (
              <img key={i} className="rules-pic-art" src={x.src!} alt={i ? '' : headingAlt(section, h)} width={176} height={100} loading="lazy" decoding="async" />
            ),
          )}
        </span>
      )}
    </>
  );
}

function CardGlossary() {
  const group = (title: string, kind: 'type' | 'range' | 'duration', keys: readonly string[]) => (
    <>
      <h3>{t(title)}</h3>
      <dl className="rules-glossary">
        {keys.map((k) => (
          <div key={k}>
            <dt>
              <img className="rules-icon" src={iconUrl(glossaryIcon(kind, k))} alt="" width={32} height={32} loading="lazy" />
              {label(kind, k)}
            </dt>
            <dd>{t(`rules.cards.${kind}.${k}`)}</dd>
          </div>
        ))}
      </dl>
    </>
  );
  return (
    <>
      {group('rules.cards.types', 'type', CARD_TYPES)}
      {group('rules.cards.ranges', 'range', CARD_RANGES)}
      {group('rules.cards.durations', 'duration', CARD_DURATIONS)}
      <h3>{t('rules.cards.traits')}</h3>
      <ul className="rules-traits">
        {CARD_TRAITS.map((tr) => (
          <li key={tr}>
            <img className="rules-icon" src={iconUrl(traitIcon(tr))} alt="" width={32} height={32} loading="lazy" />
            {traitName(tr)}
          </li>
        ))}
      </ul>
      <p className="small muted">{t('rules.cards.traitsNote')}</p>
      <h3>{t('rules.cards.energyTitle')}</h3>
      <p className="rules-energy">
        <img className="rules-icon" src={iconUrl('energy-badge')} alt="" width={32} height={32} loading="lazy" />
        {t('rules.cards.energyBadge')}
      </p>
    </>
  );
}

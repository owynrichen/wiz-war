import type { ExpansionId, OptionalRules } from '@wizwar/engine';
import { t } from './i18n';
import { navigate, type RulesSection } from './rulesData';
import './matchRules.css';

/** The "9th edition feel" preset (R-19, specs/018): the 8th edition options the 9th made standard, plus its draw,
 * setup and counter rules. */
export const NINTH_EDITION = ['heavyItems', 'permanentCreations', 'refillHand', 'treasuresOnLair', 'reattackAfterCounter'] as const;

/** Each optional rule's paragraph in the rules reference (rules.optional.pN). */
const RULE_PARAGRAPH: Record<string, number> = {
  unclutteredMinds: 2,
  deadlyTreasures: 3,
  heavyItems: 4,
  permanentCreations: 5,
  treasureHunters: 6,
  teleportRule: 7,
  refillHand: 8,
  treasuresOnLair: 9,
  reattackAfterCounter: 10,
};

const EXPANSION_SECTION: Record<ExpansionId, RulesSection> = {
  'malefic-curses': 'maleficCurses',
  'bestial-forces': 'bestialForces',
  'classic-grimoire': 'classicGrimoire',
};

export interface MatchRulesInfo {
  options?: OptionalRules | null;
  expansions?: readonly ExpansionId[] | null;
  spellbook?: boolean;
  deck?: string | null;
}

interface Entry {
  key: string;
  name: string;
  help: string;
  href: string;
}

/** The match's optional rules, expansions and deck choice, each with a short description and its rules paragraph. */
export function matchRuleEntries(info: MatchRulesInfo): Entry[] {
  const o = (info.options ?? {}) as Record<string, unknown>;
  const out: Entry[] = [];
  const ninth = NINTH_EDITION.every((k) => o[k]);
  if (ninth) out.push({ key: 'ninthEdition', name: t('rule.ninthEdition'), help: t('rule.ninthEdition.help'), href: '/rules/optional#optional-p11' });
  for (const [k, p] of Object.entries(RULE_PARAGRAPH))
    if (o[k] && !(ninth && (NINTH_EDITION as readonly string[]).includes(k))) out.push({ key: k, name: t(`rule.${k}`), help: t(`rule.${k}.help`), href: `/rules/optional#optional-p${p}` });
  if (typeof o.minotaurCharge === 'string')
    out.push({ key: 'minotaurCharge', name: `${t('rule.minotaurCharge')}: ${t(`rule.minotaurCharge.${o.minotaurCharge}`)}`, help: t('rule.minotaurCharge.help'), href: '/rules/bestialForces' });
  if (info.deck) out.push({ key: 'deck', name: t('wait.deck.ninth'), help: t('wait.deck.ninth.help'), href: '/rules/optional#optional-p13' });
  for (const e of info.expansions ?? []) out.push({ key: `expansion-${e}`, name: t(`expansion.${e}`), help: t(`expansion.${e}.help`), href: `/rules/${EXPANSION_SECTION[e]}` });
  if (info.spellbook) out.push({ key: 'spellbook', name: t('wait.spellbook'), help: t('wait.spellbook.help'), href: '/rules/optional#optional-p12' });
  return out;
}

/** The match's active optional rules, shown during play, to spectators and in replays (wiz-war-wu30). */
export function MatchRules({ info }: { info: MatchRulesInfo }) {
  const entries = matchRuleEntries(info);
  return (
    <section className="match-rules small" data-testid="match-rules" aria-label={t('game.matchRules')}>
      <h3>{t('game.matchRules')}</h3>
      {entries.length === 0 ? (
        <p className="muted">{t('game.matchRules.none')}</p>
      ) : (
        <ul>
          {entries.map((e) => (
            <li key={e.key} data-rule={e.key}>
              <a href={e.href} onClick={(ev) => (ev.preventDefault(), navigate(e.href))}>
                {e.name}
              </a>
              <span className="muted"> — {e.help}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

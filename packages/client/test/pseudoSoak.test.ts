// specs/005-localization SC-001 (soak): AI plays whole games; every log line, action, prompt and option the
// players would see is rendered in the test languages, and none of it may still be English.
// SOAK_GAMES=n runs more games (default 6).
import { describe, expect, it } from 'vitest';
import { applyActionMut, listActions, newGame, type GameState, type Msg } from '@wizwar/engine';
import { chooseAction, type AIStyle } from '../../ai/src/index.js';
import { engineText, registerMessages, setLocale, t } from '../src/i18n';
import { libraryEntries } from '../src/libraryData';
import enUi from '../../../data/locales/en.ui.json';
import enSettings from '../../../data/locales/en.settings.json';
import enReport from '../../../data/locales/en.report.json';

const NAMES = ['Ann', 'Bob', 'Cy', 'Di'];
const STYLES: AIStyle[] = ['casual', 'tactical', 'competitive'];

/** English words left in pseudo-translated text: pseudo accents every message word, so a plain ASCII word of three
 * or more letters (other than player names) is text that never went through a message. */
export function englishLeft(text: string): string[] {
  // whole words (any script); Intl list words ("and", "or") come from the browser in the active language
  const words = text.split(/[^\p{L}]+/u).filter((w) => w.length >= 3 && /^[A-Za-z]+$/.test(w));
  return words.filter((w) => !NAMES.includes(w) && !/^(and|or)$/.test(w));
}

function* shown(s: GameState): Generator<{ text?: string; label?: string; prompt?: string; msg?: Msg }> {
  for (const p of s.players) for (const a of listActions(s, p.id)) yield a;
  const d = s.pending[0];
  if (d?.kind === 'choice') {
    yield { prompt: d.prompt, msg: d.promptMsg };
    for (const o of d.options) if (!s.cards[o.id]) yield o;
  }
}

describe.each(['pseudo', 'pseudo-rtl'])('pseudo-locale soak: %s', (tag) => {
  const games = Number(process.env.SOAK_GAMES ?? 6);

  // one test per game, so a busy machine can't push the whole soak past its time budget (wiz-war-muk)
  for (let seed = 1; seed <= games; seed++)
    it(`shows no English in AI game ${seed}`, () => {
      setLocale(tag);
      const problems = new Map<string, string>();
      const check = (where: string, text: string) => {
        const left = englishLeft(text);
        if (left.length && problems.size < 40) problems.set(`${where}: ${text}`, left.join(' '));
      };
      const n = 2 + (seed % 3);
      const s = newGame({ seed, side: seed % 2 ? 'A' : 'B', players: NAMES.slice(0, n).map((name, i) => ({ id: `p${i}`, name })) });
      for (let step = 0; step < 3000 && !s.winner; step++) {
        if (step % 5 === 0) for (const x of shown(s)) check('action', engineText(x));
        const pid = s.pending[0]?.playerId ?? s.players[s.turn.active].id;
        const i = Number(pid.slice(1));
        const a = chooseAction(s, pid, { style: STYLES[(seed + i) % 3], seed: seed * 31 + i });
        if (!a) break;
        applyActionMut(s, { playerId: pid, action: a });
      }
      for (const e of s.log) check('log', engineText(e));
      setLocale('en');
      expect([...problems].map(([k, v]) => `${k}  <- ${v}`)).toEqual([]);
    });

  it('translates every interface message and Library entry', () => {
    setLocale(tag);
    const problems: string[] = [];
    // placeholders filled with a name, so every plural and select branch's own words are checked
    // the settings menu's and the report chunks' text (registered when those chunks load)
    registerMessages(enSettings);
    registerMessages(enReport);
    for (const key of Object.keys({ ...enUi, ...enSettings, ...enReport }).filter((k) => !k.startsWith('_'))) {
      const out = t(key, { name: 'Ann', n: 2, count: 2, card: 'Ann', target: 'Ann' });
      if (englishLeft(out.replace(/\{\w+\}/g, '')).length) problems.push(`${key}: ${out}`);
    }
    for (const e of libraryEntries()) for (const text of [e.name, e.group, e.summary]) if (text && englishLeft(text).length) problems.push(`${e.section}/${e.id}: ${text}`);
    setLocale('en');
    expect(problems).toEqual([]);
  });
});

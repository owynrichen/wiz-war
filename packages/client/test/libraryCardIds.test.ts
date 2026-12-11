// wiz-war-xp6m: the Library's expansion text (rules notes, tutorial voice captions) names cards, never card ids,
// even though the voice rows module loads before the expansion cards register.
import { describe, expect, it, vi } from 'vitest';

// the client build's engine: the core, without the expansion schools until ensureExpansions (vite.config.ts alias)
vi.mock('@wizwar/engine', () => import('../../engine/src/core'));
import { captionIn, spokenKeys } from '../src/voiceLibrary';
import { ensureExpansions } from '../src/expansions';
import { playableCards } from '@wizwar/engine';

describe('Library expansion text has no card ids (wiz-war-xp6m)', () => {
  it('captions and entries name every card', async () => {
    await ensureExpansions();
    const { libraryEntries } = await import('../src/libraryData');
    const ids = playableCards().map((c) => c.id);
    expect(ids.some((id) => id.startsWith('hexcraft-'))).toBe(true);
    const hasId = (s: string) => ids.find((id) => new RegExp(`(^|[^\\w-])${id}([^\\w-]|$)`).test(s));
    for (const k of spokenKeys()) expect(hasId(captionIn('en', k.key, k.params)), k.key).toBeUndefined();
    for (const e of libraryEntries().filter((x) => x.section === 'malefic-curses' || x.section === 'voice' || x.section === 'rules'))
      for (const s of [e.name, e.group, e.summary]) expect(hasId(s), `${e.section}/${e.id}`).toBeUndefined();
  });
});

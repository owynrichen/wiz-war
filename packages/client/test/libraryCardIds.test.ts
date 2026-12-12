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
    for (const e of libraryEntries().filter((x) => x.section === 'malefic-curses' || x.section === 'bestial-forces' || x.section === 'voice' || x.section === 'rules'))
      for (const s of [e.name, e.group, e.summary]) expect(hasId(s), `${e.section}/${e.id}`).toBeUndefined();
  });
});

describe('Bestial Forces Library section (wiz-war-pjh.1.12)', () => {
  it('has the schools, the six creatures with 3D previews, the six spirits, the relics and rules notes', async () => {
    await ensureExpansions();
    const { libraryEntries } = await import('../src/libraryData');
    const bf = libraryEntries().filter((x) => x.section === 'bestial-forces');
    expect(bf.filter((e) => e.id.startsWith('school-'))).toHaveLength(3);
    const creatures = bf.filter((e) => e.id.startsWith('creature-'));
    expect(creatures.map((e) => e.id).sort()).toEqual(['creature-boggart', 'creature-drake', 'creature-genie', 'creature-grendel', 'creature-minotaur', 'creature-totem-spirit']);
    expect(creatures.every((e) => e.preview.type === 'piece')).toBe(true);
    expect(bf.filter((e) => e.id.startsWith('spirit-of-the-'))).toHaveLength(6);
    expect(bf.filter((e) => e.group === 'Relics')).toHaveLength(4);
    expect(bf.filter((e) => e.id.startsWith('rule-')).length).toBeGreaterThan(5);
  });
});

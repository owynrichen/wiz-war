import { describe, expect, it } from 'vitest';
import { ALL_CARDS, ART_MANIFEST, SECTORS, sourceArt } from '@wizwar/engine';
import { artProgress, artStatus, findEntry, libraryEntries, matches, SECTIONS } from '../src/libraryData';

describe('Library catalogue', () => {
  const entries = libraryEntries();

  it('lists every card and sector tile', () => {
    for (const c of ALL_CARDS) expect(findEntry('cards', c.id), c.id).toBeDefined();
    for (const s of SECTORS) expect(findEntry('boards', s.id), s.id).toBeDefined();
  });

  it('shows every art manifest entry somewhere (no orphans)', () => {
    const shown = new Set(entries.flatMap((e) => e.art.map((a) => `${a.kind}:${a.id}`)));
    // a token drawn from a model is shown as that model; the painted UI kit and the audio (its "Audio test" row) are on the style page (?ui=gallery)
    const orphans = ART_MANIFEST.entries
      .filter((a) => a.kind !== 'ui' && a.kind !== 'audio')
      .map((a) => sourceArt(a))
      .map((a) => `${a.kind}:${a.id}`)
      .filter((k) => !shown.has(k));
    expect(orphans).toEqual([]);
  });

  it('has unique ids, valid sections and resolvable related links', () => {
    const keys = entries.map((e) => `${e.section}/${e.id}`);
    expect(new Set(keys).size).toBe(keys.length);
    const sections = new Set(SECTIONS.map((s) => s.id));
    for (const e of entries) {
      expect(sections.has(e.section)).toBe(true);
      for (const r of e.related) expect(findEntry(r.section, r.id), `${e.id} -> ${r.section}/${r.id}`).toBeDefined();
    }
  });

  it('searches and filters by art status', () => {
    const fireball = entries.find((e) => e.name === 'Fireball' && e.section === 'cards')!;
    expect(matches(fireball, 'fire', 'all')).toBe(true);
    expect(matches(fireball, 'zzz', 'all')).toBe(false);
    // drawn from data with its approved painted illustration (scans replaced 2026-11-29)
    expect(artStatus(fireball)).toBe('approved');
    expect(matches(fireball, '', 'approved')).toBe(true);
    expect(fireball.preview).toEqual({ type: 'card', defId: fireball.id });
    const p = artProgress();
    expect(p.total).toBe(ART_MANIFEST.entries.filter((a) => !(a.kind === 'token' && a.from)).length);
    expect(p.scans).toBe(0);
  });
});

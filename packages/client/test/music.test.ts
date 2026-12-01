import { describe, expect, it } from 'vitest';
import { newGame, viewFor } from '@wizwar/engine';
import { gameTrack, matchTrack, MUSIC, MUSIC_TRACKS, musicIntensity } from '../src/music';
import { layerGains } from '../src/audio/engine';
import sounds from '../../../data/audio/sounds.json';

const game = () =>
  newGame({
    seed: 1,
    side: 'A',
    players: [
      { id: 'p0', name: 'A' },
      { id: 'p1', name: 'B' },
    ],
  });

describe('music', () => {
  it('picks a fixed gameplay loop per match', () => {
    expect(gameTrack('abc')).toBe(gameTrack('abc'));
    expect(MUSIC.game).toContain(gameTrack('xyz'));
  });

  it('plays the stinger for the viewer at the end, and the tutorial loop for scripted games', () => {
    const s = game();
    expect(matchTrack(viewFor(s, 'p0'), 'p0', 'm').loop).toBe(true);
    s.winner = 'p0';
    expect(matchTrack(viewFor(s, 'p0'), 'p0', 'm')).toEqual({ id: MUSIC.victory, loop: false });
    expect(matchTrack(viewFor(s, 'p1'), 'p1', 'm').id).toBe(MUSIC.defeat);
    const t = game();
    t.config = { ...t.config, scenario: {} as never };
    expect(matchTrack(viewFor(t, 'p0'), 'p0', 'm').id).toBe(MUSIC.tutorial);
  });

  it('rises when an enemy is close, life is low or a treasure is carried', () => {
    const s = game();
    const [a, b] = s.players;
    b.pos = { x: a.pos.x + 20, y: a.pos.y + 20 };
    expect(musicIntensity(viewFor(s, 'p0'), 'p0')).toBe(0);
    expect(musicIntensity(viewFor(s, null), null)).toBe(0);
    a.treasure = 't';
    expect(musicIntensity(viewFor(s, 'p0'), 'p0')).toBe(0.7);
    a.treasure = null;
    a.life = 4;
    expect(musicIntensity(viewFor(s, 'p0'), 'p0')).toBe(1);
    a.life = 15;
    b.pos = { x: a.pos.x + 1, y: a.pos.y + 1 };
    expect(musicIntensity(viewFor(s, 'p0'), 'p0')).toBe(1);
  });

  it('keeps the layering subtle', () => {
    expect(layerGains(0)).toEqual([1, 0]);
    const [base, tense] = layerGains(1);
    expect(base).toBeGreaterThan(0.5);
    expect(tense).toBeLessThan(1);
  });

  it('every track in the catalogue is listed, and each gameplay loop has its tension layer', () => {
    const music = (sounds as { music: Record<string, { layer?: string }> }).music;
    const listed = new Set(MUSIC_TRACKS.map((m) => m.id));
    for (const [id, t] of Object.entries(music)) {
      expect(listed.has(id), id).toBe(true);
      if (t.layer) expect(music[t.layer], t.layer).toBeDefined();
    }
  });
});

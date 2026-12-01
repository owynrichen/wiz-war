// Music (wiz-war-nzy.3): which track plays on each screen, and the adaptive intensity in a match. Tracks are in
// data/audio/sounds.json under `music` (tools/audio/music-process.mjs); `music` is the lazy audio facade, so nothing
// streams before the first gesture, and the music bus volume and mute in the settings apply.
import { useEffect } from 'react';
import type { GameView } from '@wizwar/engine';
import { music } from './audio';

export const MUSIC = {
  menu: 'music-menu',
  lobby: 'music-lobby',
  tutorial: 'music-tutorial',
  victory: 'music-victory',
  defeat: 'music-defeat',
  /** gameplay loops; each has a `-tension` layer (sounds.json `layer`) */
  game: ['music-game-1', 'music-game-2', 'music-game-3'],
} as const;

/** Every track, for the Library's Music section. */
export const MUSIC_TRACKS: { id: string; group: 'screens' | 'gameplay' | 'stingers' }[] = [
  { id: MUSIC.menu, group: 'screens' },
  { id: MUSIC.lobby, group: 'screens' },
  { id: MUSIC.tutorial, group: 'screens' },
  ...MUSIC.game.flatMap((id) => [
    { id, group: 'gameplay' as const },
    { id: `${id}-tension`, group: 'gameplay' as const },
  ]),
  { id: MUSIC.victory, group: 'stingers' },
  { id: MUSIC.defeat, group: 'stingers' },
];

/** The gameplay loop for a match: fixed per match id, so everyone hears the same one. */
export function gameTrack(matchId: string): string {
  let h = 0;
  for (const c of matchId) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return MUSIC.game[h % MUSIC.game.length];
}

/**
 * Tension, 0 calm .. 1 tense, for the viewer: an enemy wizard close by, low life, or carrying a treasure.
 * Spectators (no `me`) get calm music.
 */
export function musicIntensity(view: GameView, me: string | null): number {
  const p = me ? view.players.find((x) => x.id === me) : null;
  if (!p || !p.alive) return 0;
  let x = 0;
  for (const o of view.players) {
    if (o.id === p.id || !o.alive) continue;
    const d = Math.abs(o.pos.x - p.pos.x) + Math.abs(o.pos.y - p.pos.y);
    x = Math.max(x, d <= 3 ? 1 : d <= 6 ? 0.5 : 0);
  }
  if (p.life <= 5) x = Math.max(x, 1);
  else if (p.life <= 8) x = Math.max(x, 0.5);
  if (p.treasure) x = Math.max(x, 0.7);
  return x;
}

/** Which track plays in a match: the tutorial loop for scripted (tutorial) games, the stinger at the end. */
export function matchTrack(view: GameView, me: string | null, matchId: string): { id: string; loop: boolean } {
  if (view.winner) return { id: !me || view.winner === me ? MUSIC.victory : MUSIC.defeat, loop: false };
  if (view.config.scenario) return { id: MUSIC.tutorial, loop: true };
  return { id: gameTrack(matchId), loop: true };
}

/** Plays a screen's track (menu, lobby). */
export function useScreenMusic(id: string | null) {
  useEffect(() => {
    if (id) music.play(id);
  }, [id]);
}

/** A match's music and its intensity; calm again when the match is left. */
export function useMatchMusic(view: GameView, me: string | null, matchId: string) {
  const { id, loop } = matchTrack(view, me, matchId);
  const x = view.winner ? 0 : musicIntensity(view, me);
  useEffect(() => {
    music.play(id, { loop, fade: loop ? 2 : 0.5 });
  }, [id, loop]);
  useEffect(() => music.intensity(x), [x]);
  useEffect(() => () => music.intensity(0), []);
}

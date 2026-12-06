// The About & Credits screen's data (wiz-war-d05): data/credits.json, built from data/art/manifest.json, the fonts
// and the runtime packages by tools/credits.mjs. Years are strings: they are names, not numbers to format. Facts about the original game are from its published rules.
import credits from '../../../data/credits.json';

export interface Credits {
  made: Record<string, number>;
  assets: { credit: string; ids: string[] }[];
  fonts: { credit: string; licence: string }[];
  packages: { name: string; licence: string }[];
}

export const CREDITS = credits as Credits;

export const ORIGINAL_GAME = {
  designer: 'Tom Jolly',
  publisher: 'Fantasy Flight Games',
  year: '2012',
  expansions: [
    { name: 'Malefic Curses', year: '2013' },
    { name: 'Bestial Forces', year: '2014' },
  ],
} as const;

/** Every asset id the credits name. */
export function creditedIds(c: Credits = CREDITS): Set<string> {
  return new Set(c.assets.flatMap((a) => a.ids));
}

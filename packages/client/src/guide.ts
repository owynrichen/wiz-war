// The tutorial guide wizard (wiz-war-3e3.4.2.7): its clips and mouth shapes (data/art/clips.json "guide",
// assets/models/guide.glb from tools/blender/guide.py). GuideWizard.tsx draws it; this file is pure data.

export const GUIDE_CLIPS = ['idle', 'talk', 'point-left', 'point-right', 'cheer', 'think', 'wave', 'surprised'] as const;
export type GuideClip = (typeof GUIDE_CLIPS)[number];
/** Clips that loop; the rest play once and then settle back into idle. */
export const GUIDE_LOOPS: GuideClip[] = ['idle', 'talk', 'point-left', 'point-right', 'think'];

/** Mouth shapes for lip sync: each but rest is a morph target `viseme-<name>` on the model's mouth. */
export const VISEMES = ['rest', 'A', 'E', 'O', 'MBP'] as const;
export type Viseme = (typeof VISEMES)[number];

/** Tutorial steps name a player wizard's clip (data/tutorial/*.json `clip`); the guide's nearest one. */
const FROM_WIZARD: Record<string, GuideClip> = {
  idle: 'idle',
  victory: 'cheer',
  read: 'think',
  maintain: 'think',
  death: 'surprised',
  hit: 'surprised',
  'hit-heavy': 'surprised',
  stunned: 'surprised',
  knockback: 'surprised',
};

/** The guide clip for a step's `clip`: a guide clip as is, a wizard clip mapped to the nearest, else talk. */
export function guideClip(clip: string | undefined): GuideClip {
  if (!clip) return 'idle';
  if ((GUIDE_CLIPS as readonly string[]).includes(clip)) return clip as GuideClip;
  return FROM_WIZARD[clip] ?? 'talk';
}

/** The viewer's side of a highlighted point (x in 0..1 across the screen) relative to the guide's own x. */
export function pointClip(targetX: number, guideX: number): GuideClip {
  return targetX < guideX ? 'point-left' : 'point-right';
}

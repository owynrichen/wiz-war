import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { GUIDE_CLIPS, GUIDE_LOOPS, guideClip, pointClip, VISEMES } from '../src/guide';
import { CLIPS } from '../src/animation';

describe('tutorial guide wizard', () => {
  it('matches data/art/clips.json, which the model checker uses', () => {
    const json = JSON.parse(readFileSync(join(__dirname, '../../../data/art/clips.json'), 'utf8'));
    expect([...GUIDE_CLIPS]).toEqual(json.guide.clips);
    expect(GUIDE_LOOPS).toEqual(json.guide.loops);
    expect([...VISEMES]).toEqual(json.guide.visemes);
  });

  it('maps every wizard clip a tutorial step can name to a guide clip', () => {
    for (const c of CLIPS) expect(GUIDE_CLIPS).toContain(guideClip(c));
    expect(guideClip('victory')).toBe('cheer');
    expect(guideClip('death')).toBe('surprised');
    expect(guideClip('cast')).toBe('talk');
    expect(guideClip('wave')).toBe('wave');
    expect(guideClip(undefined)).toBe('idle');
  });

  it('points toward the viewer’s side of the highlight', () => {
    expect(pointClip(0.2, 0.9)).toBe('point-left');
    expect(pointClip(0.95, 0.1)).toBe('point-right');
  });
});

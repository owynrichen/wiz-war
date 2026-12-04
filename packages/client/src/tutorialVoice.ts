// The guide's talking time for a line with no voice (TutorialGame.tsx); voiced lines are looked up in
// audio/voiceLines.ts.

/** How long the guide talks (the talk clip) for a line with no voice: about reading speed, 2 to 8 seconds. */
export function talkSeconds(text: string): number {
  const words = text.split(/\s+/).filter(Boolean).length;
  return Math.min(8, Math.max(2, words * 0.3));
}

// Targeting yourself in first person (wiz-war-8ew.49): your own figure is hidden there, so when you are a legal
// target the camera shows a "Target yourself" button instead.

/** Whether to show the self-target button: first person (not mid-replay), and you are a highlighted target. */
export function showSelfTarget(firstPerson: boolean, replaying: boolean, me: string | null, highlights: ReadonlySet<string>): boolean {
  return firstPerson && !replaying && !!me && highlights.has(`wz:${me}`);
}

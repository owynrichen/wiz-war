// The views a page's socket received (wiz-war-i3m6): protocol 5 sends a full `state` view, then patches to it.
import { applyViewPatch } from '../../engine/src/viewPatch.ts';

/** One per socket: returns the full view of each `state` message (null if a patch didn't fit: the client resyncs). */
export function viewTracker() {
  let base = null;
  return (msg) => {
    if (msg.t !== 'state') return undefined;
    if (!msg.patch) return (base = msg.view);
    try {
      return (base = applyViewPatch(base, msg.patch));
    } catch {
      return (base = null);
    }
  };
}

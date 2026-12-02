// One requestAnimationFrame loop shared by every audio visualiser (wiz-war-nzy.9). It runs only while some
// visualiser is subscribed (playing and on screen) and the tab is visible.
type Frame = (now: number) => void;

const subs = new Set<Frame>();
let raf = 0;

function loop(now: number) {
  raf = 0;
  for (const f of [...subs]) f(now);
  schedule();
}

function schedule() {
  if (raf || !subs.size || (typeof document !== 'undefined' && document.hidden)) return;
  raf = requestAnimationFrame(loop);
}

if (typeof document !== 'undefined') document.addEventListener('visibilitychange', schedule);

/** Calls `f` every frame until the returned function is called. */
export function onFrame(f: Frame): () => void {
  subs.add(f);
  schedule();
  return () => {
    subs.delete(f);
    if (!subs.size && raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  };
}

/** How many visualisers are animating (tests). */
export const frameSubscribers = () => subs.size;

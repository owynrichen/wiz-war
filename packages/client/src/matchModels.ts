// Which models a match needs, in the order to fetch them (wiz-war-8ew.38): the table and board pieces and the
// players' own pieces first, then what is likely to turn up (forms and items in hand, traps, created walls,
// damage); every other model loads the first time a piece needs it. Fetching starts as soon as there is a match in
// 3D (the waiting room); the 3D board then parses them from three's cache. The 2D view fetches nothing ahead:
// its top-down renders load just the models of the pieces on the board (wiz-war-5aux).
// No three.js here.
import { CARD_DEFS, type GameView } from '@wizwar/engine';
import { ART_MANIFEST } from './gameArt';
import { modelUrl } from './Model3D';
import { objectModelId, slug, wizardModel } from './pieceModels';
import { endTimed, span, warn } from './telemetry';

/** Models every board shows. */
const BOARD = ['table', 'wall', 'wall-b', 'wall-c', 'column', 'column-b', 'column-c', 'door', 'wizard', 'treasure', 'die', 'life-dial'];
/** Pieces that often appear mid-game. */
const LIKELY = ['trap', 'trap-booby-trap', 'created-wall', 'rubble', 'wall-cracked', 'wall-broken', 'dropped-item', ...['wall-cracked', 'wall-broken'].flatMap((w) => [`${w}-b`, `${w}-c`])];

export interface ModelPlan {
  /** needed to show the board as it stands */
  essential: string[];
  /** likely soon, then the rest */
  later: string[];
}

/** The models (manifest ids that have a model file) for this match, in fetch order. With no view (the waiting
 * room), the board pieces are essential and the rest follow. */
export function modelPlan(view: GameView | null, me: string | null): ModelPlan {
  // the other table woods load only as 'table' when chosen (modelUrl), never alongside it
  const all = ART_MANIFEST.entries.filter((e) => e.kind === 'model' && !e.id.startsWith('table-')).map((e) => e.id);
  const essential = [...BOARD];
  const likely = [...LIKELY];
  if (view) {
    if (view.board.portals?.length) essential.push('portal');
    for (const p of view.players) essential.push(wizardModel(view, p).id);
    for (const o of view.objects) essential.push(objectModelId(view, o, me));
    for (const e of Object.values(view.board.edges)) {
      if (e.cracks > 0) essential.push(...['wall-cracked', 'wall-broken'].flatMap((w) => [w, `${w}-b`, `${w}-c`]));
      if (e.createdBy) essential.push('created-wall');
      if (e.destroyed) essential.push('rubble');
    }
    // forms and items for the cards in my hand and the items carried
    const mine = view.players.find((p) => p.id === me);
    for (const c of [...(mine?.hand ?? []), ...view.players.flatMap((p) => p.items)]) {
      const defId = view.cards[c]?.defId;
      const def = defId ? CARD_DEFS[defId] : undefined;
      if (!def) continue;
      likely.unshift(
        `item-${slug(def.id)}`,
        `form-${def.name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/-(form|body)$/, '')}`,
      );
    }
  } else essential.push('portal');
  const has = (id: string) => all.includes(id) && !!modelUrl(id);
  const ess = [...new Set(essential)].filter(has);
  // only what this match can show; every other model loads when a piece first needs it
  const later = [...new Set(likely)].filter((id) => has(id) && !ess.includes(id));
  return { essential: ess, later };
}

const fetched = new Map<string, Promise<void>>();
const finished = new Set<string>();
/** listeners for progress on the essential models */
const progress = { done: 0, total: 0, listeners: new Set<() => void>() };

/** Fetch one model file into three's cache (once a session; the 3D loader reuses it). */
function warm(id: string): Promise<void> {
  const url = modelUrl(id);
  if (!url) return Promise.resolve();
  let p = fetched.get(url);
  if (!p) {
    p = import('./Gltf')
      .then((m) => m.fetchModelFile(url))
      .then(
        () => void finished.add(url),
        (e) => {
          finished.add(url);
          warn('wizwar.client.asset.failed', `Model ${id} failed to load: ${e?.message}`);
        },
      );
    fetched.set(url, p);
  }
  return p;
}

/** Fetch `ids` a few at a time, in order. */
async function warmAll(ids: string[], parallel: number, each?: () => void) {
  const queue = [...ids];
  await Promise.all(
    Array.from({ length: Math.min(parallel, queue.length) }, async () => {
      while (queue.length) {
        await warm(queue.shift()!);
        each?.();
      }
    }),
  );
}

function saveData(): boolean {
  return !!(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
}

let started = '';
/** Start fetching the match's models: the essentials now, the rest when the browser is idle (only the likely
 * ones when the user asked to save data). Safe to call on every render; restarts only when the plan changes. */
export function prefetchMatchModels(view: GameView | null, me: string | null, view3d = true): void {
  // the 2D board fetches only the models of the pieces it draws (topDown.ts); nothing to warm
  if (!view3d || typeof window === 'undefined' || typeof fetch === 'undefined') return;
  const plan = modelPlan(view, me);
  const sig = plan.essential.join() + '|' + plan.later.join();
  if (sig === started) return;
  started = sig;
  progress.total = plan.essential.length;
  const tick = () => {
    progress.done = plan.essential.filter((id) => finished.has(modelUrl(id)!)).length;
    progress.listeners.forEach((l) => l());
  };
  tick();
  const sp = span('wizwar.models.essential', { 'wizwar.models.count': plan.essential.length });
  void warmAll(plan.essential, 4, tick).then(() => {
    endTimed(sp, 'wizwar.client.models.duration');
    const rest = saveData() ? plan.later.slice(0, LIKELY.length) : plan.later;
    // a busy 3D board is never idle, so don't wait long
    if (window.requestIdleCallback) window.requestIdleCallback(() => void warmAll(rest, 2), { timeout: 1500 });
    else setTimeout(() => void warmAll(rest, 2), 200);
  });
}

/** How many of the last plan's essential models have been fetched, of how many. */
export function essentialProgress(): { done: number; total: number } {
  return { done: progress.done, total: progress.total };
}

export function onEssentialProgress(fn: () => void): () => void {
  progress.listeners.add(fn);
  return () => progress.listeners.delete(fn);
}

/** Fetch promise of the essentials, for a 'setting up the table' wait. */
export function essentialsReady(view: GameView | null, me: string | null): Promise<void> {
  prefetchMatchModels(view, me);
  return Promise.all(modelPlan(view, me).essential.map(warm)).then(() => undefined);
}

// Lets the side panel (which doesn't load three.js) ask the 3D camera to show a player (wiz-war-8ew.44.3).
import { createContext } from 'react';

const bus = new EventTarget();

export function focusPlayer(playerId: string) {
  bus.dispatchEvent(new CustomEvent('focus', { detail: playerId }));
}

export function onFocusPlayer(fn: (playerId: string) => void): () => void {
  const h = (e: Event) => fn((e as CustomEvent<string>).detail);
  bus.addEventListener('focus', h);
  return () => bus.removeEventListener('focus', h);
}

/** Where the camera controls render: the game's Camera panel (spec 007), or over the board when there is none. */
export const CameraSlot = createContext<HTMLElement | null>(null);

/**
 * The tutorial's camera focus (wiz-war-y5k): what the guide is talking about, for the step. The 3D camera glides to
 * frame it (with the human's wizard) and back when it's cleared; the 2D board zooms and pans to it. Null clears it.
 * Kept until cleared, so a view that mounts later (switching 2D/3D) picks it up.
 */
export interface TutorialCameraFocus {
  /** changes per step */
  key: string;
  /** board squares to frame */
  squares: { x: number; y: number }[];
  /** table things off the board (3D only) */
  table: ({ kind: 'pile'; pile: 'deck' | 'discard' } | { kind: 'playArea' | 'lifeDial'; player: string })[];
  /** whose wizard to keep in the picture */
  player: string | null;
}
let tutorialFocus: TutorialCameraFocus | null = null;
export function setTutorialFocus(f: TutorialCameraFocus | null) {
  if ((f?.key ?? null) === (tutorialFocus?.key ?? null)) return;
  tutorialFocus = f;
  bus.dispatchEvent(new CustomEvent('tutorialFocus', { detail: f }));
}
/** Clear the focus `key` set, unless the next step's focus replaces it first (so the camera goes straight on). */
export function clearTutorialFocus(key: string) {
  setTimeout(() => tutorialFocus?.key === key && setTutorialFocus(null), 0);
}
export function onTutorialFocus(fn: (f: TutorialCameraFocus | null) => void): () => void {
  const h = (e: Event) => fn((e as CustomEvent<TutorialCameraFocus | null>).detail);
  bus.addEventListener('tutorialFocus', h);
  if (tutorialFocus) fn(tutorialFocus);
  return () => bus.removeEventListener('tutorialFocus', h);
}

/** World points (x, y, z) to client pixels, from the 3D camera while it's on screen (null when there's none). */
type Projector = (pts: [number, number, number][]) => ({ x: number; y: number } | null)[];
let projector: Projector | null = null;
export function setProjector(p: Projector | null) {
  projector = p;
}
export function projectPoints(pts: [number, number, number][]): ({ x: number; y: number } | null)[] | null {
  return projector ? projector(pts) : null;
}
/** Where the 3D table puts things off the board (piles, play areas, life dials), from the 3D view. */
type TablePoints = (f: TutorialCameraFocus['table'][number]) => [number, number, number][];
let tablePoints: TablePoints | null = null;
export function setTablePoints(fn: TablePoints | null) {
  tablePoints = fn;
}
export function tablePointsOf(f: TutorialCameraFocus['table'][number]): [number, number, number][] {
  return tablePoints?.(f) ?? [];
}

// The main menu tour (wiz-war-hmf): on a first visit the chosen tutor shows the player round the main menu. This file
// is on the first screen, so it only decides whether the tour shows; the tour itself loads lazily (MenuTour.tsx).

export const TOUR_KEY = 'wizwar.menuTour';
export const TOUR_EVENT = 'wizwar-menu-tour';

export interface TourState {
  /** localStorage: 'seen' once the tour has been shown on this device */
  seen: string | null;
  /** browser automation: the tour stays out of other tests' way unless the URL asks for it */
  automated: boolean;
  /** ?menuTour on the URL (tests): behave as for a person */
  asked: boolean;
  /** a deep link (?join, ?replay): the player came for something else */
  deepLink: boolean;
}

/** Show the tour once per device, and not over a deep link. */
export function shouldShowTour(s: TourState): boolean {
  if (s.seen || s.deepLink) return false;
  return !s.automated || s.asked;
}

export function tourState(): TourState {
  const q = new URLSearchParams(location.search);
  let seen: string | null = null;
  try {
    seen = localStorage.getItem(TOUR_KEY);
  } catch {
    // private mode: shown each visit
  }
  return { seen, automated: !!navigator.webdriver, asked: q.has('menuTour'), deepLink: q.has('join') || q.has('replay') };
}

export function markTourSeen() {
  try {
    localStorage.setItem(TOUR_KEY, 'seen');
  } catch {
    // private mode
  }
}

/** Settings > Gameplay "Replay menu tour": the main menu shows it again (now, or when it is next open). */
export function replayTour() {
  try {
    localStorage.removeItem(TOUR_KEY);
  } catch {
    // private mode
  }
  window.dispatchEvent(new Event(TOUR_EVENT));
}

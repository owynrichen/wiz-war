// Pass-and-play (specs/017-offline-play US4): several players share one device against the in-browser host. Each
// player is a guest of their own with their own connection (useNet slots 1-3), so the host and its hidden
// information work exactly as online; this hook shows the player whose decision the game is waiting for, and asks
// for a hand-off between two people (HandOff.tsx) so no one sees another player's hand.
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useNet, type NetState } from '../net';
import { localTransport } from './localHost';
import { OFFLINE_MODE } from './mode';

const KEY = 'wizwar.offline.hotseat';
const listeners = new Set<() => void>();
let names: string[] = (() => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 3) : [];
  } catch {
    return [];
  }
})();

/** The other players on this device (up to three; empty: one player against the AI). Kept across reloads. */
export const hotseatNames = () => names;
export function setHotseatNames(next: string[]) {
  names = next.slice(0, 3);
  localStorage.setItem(KEY, JSON.stringify(names));
  listeners.forEach((f) => f());
}
const subscribe = (f: () => void) => (listeners.add(f), () => void listeners.delete(f));

type Net = ReturnType<typeof useNet>;

export interface HandOffRequest {
  /** the player to pass the device to */
  name: string;
  confirm: () => void;
}

/** The seat a connection holds in its match, if it plays in it. */
const seatOf = (s: NetState) => (s.match && s.guestId ? s.match.seats.find((x) => x.kind === 'human' && x.guestId === s.guestId)?.playerId : undefined);

/**
 * The connection the page shows and plays: the primary one, or in a pass-and-play match the player who must act now.
 * Online, or offline with one player, it is just `primary`.
 */
export function useHotseat(primary: Net): Net & { handOff: HandOffRequest | null } {
  const others = useSyncExternalStore(subscribe, hotseatNames, hotseatNames);
  const on = (i: number) => OFFLINE_MODE && others.length > i;
  // always three hooks (rules of hooks); the unused ones never connect
  const extra = [useNet(localTransport, 1, on(0)), useNet(localTransport, 2, on(1)), useNet(localTransport, 3, on(2))];
  const peers = [primary, ...extra.slice(0, OFFLINE_MODE ? others.length : 0)];
  const match = primary.st.match;

  // each extra player has their own name, and joins the match the first player sets up here
  useEffect(() => {
    if (!OFFLINE_MODE) return;
    extra.forEach((p, i) => {
      if (!on(i) || !p.st.guestId) return;
      if (others[i] && p.st.name !== others[i]) p.api.rename(others[i]);
      if (match?.status === 'lobby' && match.hostId === primary.st.guestId && p.st.match?.id !== match.id) p.api.join(match.id);
    });
  });

  // who is shown: the seated player with something to decide (the one shown keeps the screen while still deciding)
  const [shown, setShown] = useState(0);
  const [asked, setAsked] = useState<number | null>(null);
  const seated = peers.map((p) => !!seatOf(p.st) && p.st.match?.id === match?.id);
  const deciding = peers.map((p, i) => seated[i] && p.st.actions.length > 0 && !!p.st.view);
  const next = deciding[shown] ? shown : deciding.findIndex(Boolean);
  // back at the menus the first player's connection is shown again
  useEffect(() => {
    if (!match && shown) setShown(0);
  }, [match, shown]);
  useEffect(() => {
    if (next < 0 || next === shown) return setAsked(null);
    // the same person keeps the device (only one human seat): no hand-off needed
    if (seated.filter(Boolean).length < 2) return setShown(next);
    setAsked(next);
  }, [next, shown, seated.filter(Boolean).length]); // eslint-disable-line react-hooks/exhaustive-deps

  const view = peers[Math.min(shown, peers.length - 1)] ?? primary;
  const api = useMemo(
    () => ({
      ...view.api,
      // the table is the same for everyone here: every player's client is ready (and caught up) at once
      ready: (matchId: string) => peers.forEach((p, i) => seated[i] && p.api.ready(matchId)),
      caughtUp: (matchId: string) => peers.forEach((p, i) => seated[i] && p.api.caughtUp(matchId)),
      // leaving a shared match leaves it for everyone at this device
      leave: () => peers.forEach((p, i) => (seated[i] || i === 0) && p.api.leave()),
    }),
    [view, ...seated], // eslint-disable-line react-hooks/exhaustive-deps
  );
  if (peers.length === 1) return { ...primary, handOff: null };
  const handOff = asked !== null && peers[asked] ? { name: peers[asked].st.name, confirm: () => (setShown(asked), setAsked(null)) } : null;
  return { st: view.st, api, handOff };
}

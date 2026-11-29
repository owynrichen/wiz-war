// Lets the side panel (which doesn't load three.js) ask the 3D camera to show a player (wiz-war-8ew.44.3).

const bus = new EventTarget();

export function focusPlayer(playerId: string) {
  bus.dispatchEvent(new CustomEvent('focus', { detail: playerId }));
}

export function onFocusPlayer(fn: (playerId: string) => void): () => void {
  const h = (e: Event) => fn((e as CustomEvent<string>).detail);
  bus.addEventListener('focus', h);
  return () => bus.removeEventListener('focus', h);
}

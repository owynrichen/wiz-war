// The minimal-UI prototypes (wiz-war-n7h): ?ui=minimal-a|minimal-b|minimal-c picks one for this tab (kept across
// in-app navigation, which drops the query); their styles load only when one is picked.
export type MinimalUi = 'minimal-a' | 'minimal-b' | 'minimal-c';
const KEY = 'wizwar.ui';
const OPTIONS: MinimalUi[] = ['minimal-a', 'minimal-b', 'minimal-c'];

function read(): MinimalUi | null {
  const q = new URLSearchParams(location.search).get('ui');
  try {
    if (q !== null) {
      if (OPTIONS.includes(q as MinimalUi)) sessionStorage.setItem(KEY, q);
      else sessionStorage.removeItem(KEY);
    }
    const v = sessionStorage.getItem(KEY);
    return OPTIONS.includes(v as MinimalUi) ? (v as MinimalUi) : null;
  } catch {
    return OPTIONS.includes(q as MinimalUi) ? (q as MinimalUi) : null;
  }
}

export const minimalUi: MinimalUi | null = typeof location === 'undefined' ? null : read();

export function installMinimalUi() {
  if (!minimalUi) return;
  document.documentElement.dataset.ui = minimalUi;
  void import('./uiMinimal.css');
}

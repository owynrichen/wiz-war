// Which match host this page plays against (specs/017-offline-play): /?offline is the in-browser host.

/** This page plays offline: against the in-browser host, with the online-only features off. */
export const OFFLINE_MODE = typeof location !== 'undefined' && new URLSearchParams(location.search).has('offline');

/** Switch between offline and online play (a new page: the connection is chosen when the app starts). */
export function switchMode(offline: boolean) {
  const q = new URLSearchParams(location.search);
  if (offline) q.set('offline', '');
  else q.delete('offline');
  const s = q.toString().replace(/=(&|$)/g, '$1');
  location.assign(`/${s ? `?${s}` : ''}`);
}

/** The card-pack code offline matches use for "my Workshop drafts" (decision 7; never a published pack's code). */
export const DRAFTS_CODE = 'WW-DRFT-0000';

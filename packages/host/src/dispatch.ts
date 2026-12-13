// Routes an authenticated client's message to the match host (specs/017-offline-play). The server runs its auth,
// rate limits and schema check first; the in-browser host runs the schema check and its local auth.
import type { MatchHost } from './matchHost.js';
import { cleanName, validateAction } from './validate.js';

/** Handle one message (already shape-checked with checkClientMessage) from `guestId` (not `auth`). False: an unknown message type. Rule and validation errors throw. */
export function dispatch(host: MatchHost, guestId: string, msg: { t: string } & Record<string, any>, ip?: string): boolean {
  switch (msg.t) {
    case 'create':
      host.create(guestId, typeof msg.settings === 'object' && msg.settings ? msg.settings : {}, ip);
      return true;
    case 'join':
      host.join(guestId, String(msg.matchId));
      return true;
    case 'leave':
      host.leave(guestId);
      return true;
    case 'configure':
      host.configure(guestId, String(msg.matchId), typeof msg.patch === 'object' && msg.patch ? msg.patch : {});
      return true;
    case 'draft':
      host.draft(guestId, String(msg.matchId), String(msg.school));
      return true;
    case 'start':
      host.start(guestId, String(msg.matchId));
      return true;
    case 'action':
      host.action(guestId, String(msg.matchId), validateAction(msg.action) as never);
      return true;
    case 'rename':
      host.rename(guestId, cleanName(msg.name) ?? '');
      return true;
    case 'look':
      host.setLook(guestId, msg.look);
      return true;
    case 'lang':
      host.setLang(guestId, msg.lang);
      return true;
    case 'ready':
      host.tableReady(guestId, String(msg.matchId));
      return true;
    case 'caughtUp':
      host.caughtUp(guestId, String(msg.matchId));
      return true;
    case 'resync':
      host.resync(guestId, String(msg.matchId));
      return true;
    default:
      return false;
  }
}

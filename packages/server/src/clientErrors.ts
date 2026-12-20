import type { Attributes } from '@opentelemetry/api';
import { ATTR_EXCEPTION_MESSAGE, ATTR_EXCEPTION_STACKTRACE, ATTR_EXCEPTION_TYPE, ATTR_URL_PATH } from '@opentelemetry/semantic-conventions';
// Client error reports (POST /api/client-errors, wiz-war-lmu): validate, trim and scrub before they become logs.

const KINDS = new Set(['error', 'unhandledrejection', 'react']);
const VIEWS = new Set(['lobby', 'waiting', 'game2d', 'game3d', 'replay', 'library', 'rules', 'other']);

/** The longest text scrubbed in full; a longer one is cut first (every caller cuts to far less afterwards). Unbounded
 * `[\w.+-]+@` / `[^\s?#)]*` scans took seconds on a 100 KB run of letters (wiz-war-nhll.3.6). */
const SCRUB_MAX = 16 * 1024;

/** Remove anything that could identify a player: tokens/UUIDs, guest ids, e-mail addresses, query strings and fragments. */
export function scrub(text: string): string {
  return (text.length > SCRUB_MAX ? text.slice(0, SCRUB_MAX) : text)
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<uuid>')
    .replace(/\bg-[0-9a-f]{8}\b/gi, '<guest>')
    .replace(/[\w.+-]{1,64}@[\w-]{1,63}\.[\w.-]{1,255}/g, '<email>')
    .replace(/(https?:\/\/[^\s?#)]{0,4000})[?#][^\s):]*/g, '$1');
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? scrub(v.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '')).slice(0, max) : undefined);

/** OTel attributes for a report (exception.* semantic conventions), or null when it isn't one. */
export function clientErrorAttributes(body: unknown): Attributes | null {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  if (typeof b.kind !== 'string' || !KINDS.has(b.kind)) return null;
  const message = str(b.message, 500);
  if (!message) return null;
  const path = str(b.path, 200);
  const version = str(b.version, 64);
  const view = typeof b.view === 'string' && VIEWS.has(b.view) ? b.view : undefined;
  const stack = str(b.stack, 4000);
  const componentStack = str(b.componentStack, 2000);
  return {
    [ATTR_EXCEPTION_TYPE]: str(b.type, 100) || 'Error',
    [ATTR_EXCEPTION_MESSAGE]: message,
    ...(stack ? { [ATTR_EXCEPTION_STACKTRACE]: stack } : {}),
    'wizwar.client.error.kind': b.kind,
    ...(componentStack ? { 'wizwar.client.component_stack': componentStack } : {}),
    ...(path ? { [ATTR_URL_PATH]: path.split(/[?#]/)[0] } : {}),
    ...(version ? { 'wizwar.client.version': version } : {}),
    ...(view ? { 'wizwar.client.view': view } : {}),
  };
}

// Asset import safety (wiz-war-czh.13, docs/architecture/change-safety.md G13): tools that write assets or the art
// manifest refuse to delete tracked files or drop manifest entries unless run with --allow-delete. The CI check
// (`node tools/asset-guard.mjs --base <sha> --head <sha>`) flags a change that removes approved assets unless the PR
// has the `asset-delete` label or a commit carries an `Asset-Delete: <reason>` trailer.
import { execFileSync } from 'node:child_process';

export const ALLOW_FLAG = '--allow-delete';
export const LABEL = 'asset-delete';
export const TRAILER = 'Asset-Delete';

export const allowDelete = (argv = process.argv) => argv.includes(ALLOW_FLAG);

/** Throws when `removed` is not empty and deletion was not allowed. `what` names the tool and what it removes. */
export function guardDeletions(what, removed, allowed = allowDelete()) {
  if (!removed.length) return;
  const list = removed
    .slice(0, 20)
    .map((r) => `  - ${r}`)
    .join('\n');
  const more = removed.length > 20 ? `\n  … and ${removed.length - 20} more` : '';
  if (allowed) {
    console.warn(`! ${what}: deleting ${removed.length} (allowed by ${ALLOW_FLAG}):\n${list}${more}`);
    return;
  }
  throw new Error(`${what} would delete ${removed.length}:\n${list}${more}\nNothing was written. Re-run with ${ALLOW_FLAG} if this is intended.`);
}

/** Files an import that replaces its own set would delete: existing files in the set that it does not write again. */
export const setDeletions = (existing, inSet, written) => {
  const w = new Set(written);
  return existing.filter((f) => inSet(f) && !w.has(f));
};

/** Manifest entry keys (kind:id) present in `before` and missing from `after`. */
export function droppedEntries(before, after) {
  const has = new Set(after.map((e) => `${e.kind}:${e.id}`));
  return before.filter((e) => !has.has(`${e.kind}:${e.id}`)).map((e) => `${e.kind}:${e.id}`);
}

/**
 * The approved assets a change removes: approved manifest entries dropped, and the files of approved entries (at
 * base) deleted under assets/. `deleted` are repo paths deleted by the change.
 */
export function removedApproved(baseManifest, headManifest, deleted) {
  const approved = baseManifest.entries.filter((e) => e.status === 'approved');
  const dropped = droppedEntries(approved, headManifest.entries).map((k) => `manifest entry ${k}`);
  const paths = new Set(deleted);
  const files = approved.flatMap((e) => [e.image, e.model, e.audio].filter((p) => p && paths.has(p))).map((p) => `file ${p}`);
  return [...dropped, ...files];
}

export const hasOverride = (labels, messages) =>
  labels
    .split(',')
    .map((l) => l.trim())
    .includes(LABEL) || messages.some((m) => new RegExp(`^${TRAILER}:\\s*\\S`, 'mi').test(m));

function ciCheck(base, head) {
  const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 28 });
  const show = (rev) => {
    try {
      return JSON.parse(git('show', `${rev}:data/art/manifest.json`));
    } catch {
      return { entries: [] };
    }
  };
  const deleted = git('diff', '--name-only', '--diff-filter=D', base, head).split('\n').filter(Boolean);
  const removed = removedApproved(show(base), show(head), deleted);
  const assetDeletes = deleted.filter((p) => p.startsWith('assets/'));
  console.log(`asset-guard: ${assetDeletes.length} files deleted under assets/, ${removed.length} approved assets removed`);
  if (!removed.length) return 0;
  const messages = git('log', '--format=%B%x00', `${base}..${head}`).split('\0');
  if (hasOverride(process.env.LABELS ?? '', messages)) {
    console.log(`Allowed by the ${LABEL} label or an ${TRAILER}: trailer:\n${removed.map((r) => `  - ${r}`).join('\n')}`);
    return 0;
  }
  console.error(
    `This change removes ${removed.length} approved assets:\n${removed.map((r) => `  - ${r}`).join('\n')}\n` +
      `If intended, add the '${LABEL}' label to the PR or an '${TRAILER}: <reason>' trailer to a commit.`,
  );
  return 1;
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const i = (f) => process.argv[process.argv.indexOf(f) + 1];
  const base = i('--base') || process.env.BASE_SHA;
  const head = i('--head') || process.env.HEAD_SHA || 'HEAD';
  if (!base || /^0+$/.test(base)) {
    console.log('asset-guard: no base commit; skipped');
    process.exit(0);
  }
  process.exit(ciCheck(base, head));
}

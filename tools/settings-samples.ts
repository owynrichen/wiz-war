// Client settings samples (wiz-war-czh.28): the localStorage blob a released client saves, taken from that release's own
// settings.ts (its defaults, plus a few values a player changed), written to
// packages/client/test/fixtures/settings/<name>.json for packages/client/test/settingsGolden.test.ts.
// Usage: npx tsx tools/settings-samples.ts <git ref> <name>   e.g. release/0.1.0-644.883712b r644-v3
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const [ref, name] = process.argv.slice(2);
if (!ref || !name) throw new Error('usage: tsx tools/settings-samples.ts <ref> <name>');
// inside the client package so its imports (react) resolve; removed afterwards
const dir = mkdtempSync(new URL('../packages/client/src/.settings-sample-', import.meta.url).pathname);
const show = (f: string) => execFileSync('git', ['show', `${ref}:packages/client/src/${f}`], { encoding: 'utf8' });
const src = show('settings.ts');
writeFileSync(join(dir, 'settings.ts'), src);
if (src.includes("from './keyNames'")) writeFileSync(join(dir, 'keyNames.ts'), show('keyNames.ts'));
const mod = await import(pathToFileURL(join(dir, 'settings.ts')).href).finally(() => rmSync(dir, { recursive: true }));
const values = { ...mod.defaults() };
// what a player might have changed in that release (only keys it had)
const changes: Record<string, unknown> = { 'graphics.table': 'walnut', 'graphics.quality': 'low', 'accessibility.reduceMotion': true, 'audio.sfx': 0.5 };
for (const [k, v] of Object.entries(changes)) if (k in values) values[k] = v;
const out = { ref, storage: { [mod.STORAGE_KEY]: JSON.stringify({ v: mod.SETTINGS_VERSION, values }) } };
const outDir = new URL('../packages/client/test/fixtures/settings/', import.meta.url).pathname;
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, `${name}.json`), JSON.stringify(out, null, 2) + '\n');
console.log(`wrote ${name}.json (v${mod.SETTINGS_VERSION}, ${Object.keys(values).length} settings)`);

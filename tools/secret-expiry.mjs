#!/usr/bin/env node
// Warns about secrets whose expiry or planned rotation date (deploy/secret-expiry.json, dates only) is within
// warnDays or past. Prints one line per due secret and exits 1 if any are due, so the monthly workflow fails and
// opens an issue. See docs/architecture/secrets.md.
import { readFileSync } from 'node:fs';

const file = new URL('../deploy/secret-expiry.json', import.meta.url);
const { warnDays = 30, secrets } = JSON.parse(readFileSync(file, 'utf8'));
const now = process.argv[2] ? new Date(process.argv[2]) : new Date();
const due = [];
for (const s of secrets) {
  const date = s.expires ?? s.rotateBy;
  const days = Math.floor((new Date(`${date}T00:00:00Z`) - now) / 86_400_000);
  if (days <= warnDays) {
    due.push(`${s.name} (${s.kind}): ${s.expires ? 'expires' : 'rotate by'} ${date}, ${days} days`);
  }
}
if (due.length) {
  console.log(due.map((d) => `- ${d}`).join('\n'));
  process.exit(1);
}
console.log(`No secret due within ${warnDays} days (${secrets.length} tracked).`);

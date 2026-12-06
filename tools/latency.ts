// Measures WebSocket round-trip latency: client action -> authoritative state broadcast.
// Usage: npx tsx tools/latency.ts [samples=60]
import WebSocket from 'ws';
import { startServer } from '../packages/server/src/server.js';

process.env.AI_DELAY = '1';
const samples = Number(process.argv[2] ?? 60);
const srv = await startServer(0);
const ws = new WebSocket(`ws://localhost:${srv.port}/ws`);
const times: number[] = [];
let matchId = '';
let sentAt = 0;
let waiting = false;

function act(action: unknown) {
  sentAt = performance.now();
  waiting = true;
  ws.send(JSON.stringify({ t: 'action', matchId, action }));
}

await new Promise<void>((done) => {
  ws.on('open', () => ws.send(JSON.stringify({ t: 'auth', name: 'Bench' })));
  ws.on('message', (raw) => {
    const m = JSON.parse(String(raw));
    if (m.t === 'welcome') ws.send(JSON.stringify({ t: 'create', settings: { maxPlayers: 4, aiFill: 'tactical' } }));
    if (m.t === 'match' && !matchId) {
      matchId = m.match.id;
      ws.send(JSON.stringify({ t: 'start', matchId }));
    }
    if (m.t === 'error' && waiting) waiting = false;
    if (m.t !== 'state') return;
    // the computer players wait for this table to be ready (wiz-war-19o)
    if (m.loading) ws.send(JSON.stringify({ t: 'ready', matchId }));
    if (waiting) {
      times.push(performance.now() - sentAt);
      waiting = false;
    }
    if (times.length >= samples || m.view.winner) return done();
    const acts = m.actions as { kind: string; action: any }[];
    if (!acts.length) return;
    const pick = acts.find((a) => a.kind === 'move') ?? acts.find((a) => a.kind === 'pass') ?? acts.find((a) => a.kind === 'endPhase') ?? acts.find((a) => a.kind === 'draw') ?? acts[0];
    act(pick.action);
  });
});
ws.close();
await srv.close();
times.sort((a, b) => a - b);
const p = (q: number) => times[Math.min(times.length - 1, Math.floor(times.length * q))].toFixed(1);
console.log(JSON.stringify({ samples: times.length, p50ms: p(0.5), p95ms: p(0.95), maxMs: times[times.length - 1].toFixed(1) }));
process.exit(0);

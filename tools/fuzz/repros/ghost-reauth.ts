// Repro (WS3): a socket that authenticates as a second guest leaves the first guest "online" forever, so the first
// guest's lobby match is never abandoned and stays in the public lobby after every socket is closed.
//   npx tsx tools/fuzz/repros/ghost-reauth.ts      (local in-process server; exit 1 = bug present)
import WebSocket from 'ws';
import { startServer } from '../../../packages/server/src/server.js';

const srv = await startServer(0, { limits: { newGuestsPerMinute: 1000, matchCreatesPerMinute: 1000 }, aiWorkers: 0 });
const ws = new WebSocket(`ws://127.0.0.1:${srv.port}/ws`);
await new Promise((ok) => ws.once('open', ok));
const send = (m: unknown) => ws.send(JSON.stringify(m));
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
for (let i = 0; i < 5; i++) {
  send({ t: 'auth', name: `g${i}`, protocol: 6 });
  await sleep(50);
  send({
    t: 'create',
    settings: { name: `ghost ${i}`, maxPlayers: 2, side: 'A', schools: null, victoryPoints: 2, reconnectSeconds: 5, disconnectPolicy: 'ai', responseSeconds: 5, turnSeconds: 0, aiFill: 'casual' },
  });
  await sleep(50);
}
ws.close();
await sleep(500);
const left = srv.manager.matches.size;
console.log(`matches left in memory after every socket closed: ${left}`);
await srv.close();
process.exit(left > 0 ? 1 : 0);

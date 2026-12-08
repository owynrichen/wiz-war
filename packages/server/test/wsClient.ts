import WebSocket from 'ws';
import { checkClientMessage, type ProtocolClientMessage } from '@wizwar/engine';

/**
 * A test WebSocket client that only sends schema-valid messages (wiz-war-czh.16); shared by the protocol contract
 * tests and the WebSocket smoke tests.
 */
export async function wsClient(url: string) {
  const ws = new WebSocket(url);
  const inbox: any[] = [];
  ws.on('message', (d) => inbox.push(JSON.parse(String(d))));
  await new Promise((ok, bad) => {
    ws.once('open', ok);
    ws.once('error', bad);
  });
  const send = (msg: ProtocolClientMessage | Record<string, unknown>, { unchecked = false } = {}) => {
    const problem = checkClientMessage(msg);
    if (problem && !unchecked) throw new Error(`invalid client message ${JSON.stringify(msg)}: ${problem}`);
    ws.send(JSON.stringify(msg));
  };
  /** the next message of type `t` (removed from the inbox) */
  const next = async (t: string, timeoutMs = 5000) => {
    const end = Date.now() + timeoutMs;
    for (;;) {
      const i = inbox.findIndex((x) => x.t === t);
      if (i >= 0) return inbox.splice(i, 1)[0];
      if (Date.now() > end) throw new Error(`timeout waiting for ${t}; got ${inbox.map((x) => x.t).join(',')}`);
      await new Promise((ok) => setTimeout(ok, 10));
    }
  };
  /** wait for in-flight replies */
  const settle = (ms = 100) => new Promise((ok) => setTimeout(ok, ms));
  return { ws, inbox, send, next, settle, close: () => ws.close() };
}

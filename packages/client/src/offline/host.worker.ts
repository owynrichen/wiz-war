// The in-browser match host (specs/017-offline-play, docs/architecture/offline.md): the same MatchHost the server
// runs, in a Web Worker. Each client connects with a MessagePort and speaks the WebSocket protocol as JSON text.
// The AI's searches run here too, off the page's thread.
import { LocalHub, MatchHost } from '@wizwar/host';

// every expansion school's code up front: a local match may use any downloaded expansion (wiz-war-pjh.5)
const schools = Promise.all([
  import('@wizwar/engine/src/expansions/schools/hexcraft.js'),
  import('@wizwar/engine/src/expansions/schools/chaos.js'),
  import('@wizwar/engine/src/expansions/schools/necromancy.js'),
  import('@wizwar/engine/src/expansions/schools/mythology.js'),
  import('@wizwar/engine/src/expansions/schools/totem.js'),
  import('@wizwar/engine/src/expansions/schools/draconic.js'),
]);

/** What the page sends the worker itself (not a client's port). */
export type HostControl = { type: 'connect'; version: string };

let host: MatchHost | null = null;
const hub = new LocalHub(() => host!);

self.onmessage = async (e: MessageEvent<HostControl>) => {
  if (e.data?.type !== 'connect' || !e.ports[0]) return;
  const port = e.ports[0];
  await schools;
  host ??= new MatchHost({ send: hub.send, version: e.data.version });
  const session = hub.connect((text) => port.postMessage(text));
  port.onmessage = (m: MessageEvent<unknown>) => {
    if (typeof m.data === 'string') session.receive(m.data);
    else if ((m.data as { type?: string })?.type === 'close') {
      session.close();
      port.close();
    }
  };
  port.postMessage({ type: 'open' });
};

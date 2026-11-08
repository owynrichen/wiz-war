import { startServer } from './server.js';

const { port } = await startServer();
console.log(`Wiz-War server listening on http://localhost:${port}`);

import { afterEach } from 'vitest';

// Vitest runs a file's tests back to back on microtasks only, so a file of long synchronous tests (AI games,
// soaks) can starve the worker's event loop past the 60 s RPC timeout ("Timeout calling onTaskUpdate").
// Yielding a macrotask after each test lets pending RPC replies through. See docs/architecture/ci.md.
afterEach(() => new Promise<void>((resolve) => setImmediate(resolve)));

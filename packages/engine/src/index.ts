// The whole engine: core plus the expansion schools, loaded eagerly (server, AI, tools, tests). The client bundles
// core.ts and loads the expansions on demand (wiz-war-pjh.5).
import './expansions/index.js';
export * from './core.js';

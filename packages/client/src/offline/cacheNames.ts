// Cache Storage names shared by the service worker (src/sw.ts) and the page (specs/017-offline-play).

/** Caches holding downloaded packs: `wizwar-pack-<id>-<release tag>`. */
export const PACK_CACHE_PREFIX = 'wizwar-pack-';

/** Lazy JS/CSS chunks (not precached): filled on first use, and by the core pack's download. */
export const CHUNK_CACHE = 'wizwar-chunks';

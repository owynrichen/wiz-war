declare const __APP_VERSION__: string;

/** Version of this frontend build (see scripts/version.mjs). */
export const FRONTEND_VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';

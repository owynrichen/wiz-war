declare const __APP_VERSION__: string;

/** Version of this client build (see scripts/version.mjs). */
export const CLIENT_VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';

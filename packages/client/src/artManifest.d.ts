// the art manifest's build-time views (vite.config.ts artManifestIndex)
declare module '*/manifest.json?library' {
  const manifest: { version: 1; entries: unknown[] };
  export default manifest;
}
declare module '*/manifest.json?game' {
  const manifest: { version: 1; entries: unknown[] };
  export default manifest;
}

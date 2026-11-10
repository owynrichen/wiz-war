import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { getVersion } from '../../scripts/version.mjs';

const CLIENT_VERSION = getVersion();

export default defineConfig({
  plugins: [
    react(),
    {
      // dist/version.json: lets the server report which client build it is serving
      name: 'wizwar-version-file',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version: CLIENT_VERSION }) });
      },
    },
  ],
  build: { assetsDir: 'static' },
  define: { __APP_VERSION__: JSON.stringify(CLIENT_VERSION) },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:3000',
      '/assets': 'http://localhost:3000',
      '/ws': { target: 'ws://localhost:3000', ws: true },
    },
  },
});

import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { getVersion } from '../../scripts/version.mjs';

export default defineConfig({
  plugins: [react()],
  build: { assetsDir: 'static' },
  define: { __APP_VERSION__: JSON.stringify(getVersion()) },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:3000',
      '/assets': 'http://localhost:3000',
      '/ws': { target: 'ws://localhost:3000', ws: true },
    },
  },
});

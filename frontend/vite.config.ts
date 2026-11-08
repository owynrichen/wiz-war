import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { getVersion } from '../scripts/version.mjs';

export default defineConfig({
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(getVersion()) },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    coverage: {
      reporter: ['text', 'lcov', 'json-summary']
    }
  },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:8080'
    }
  }
});

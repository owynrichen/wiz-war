import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    coverage: {
      reporter: ['text', 'lcov', 'json-summary']
    }
  },
  server: {
    port: 8080,
    host: '0.0.0.0',
    allowedHosts: ['dev.owynrichen.com'],
    proxy: {
      '/api': 'http://127.0.0.1:8081'
    }
  }
});

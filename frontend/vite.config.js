import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const BACKEND_TARGET = process.env.VITE_BACKEND_URL || 'http://127.0.0.1:8000';

export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    port: 5173,
    proxy: {
      '/api': { target: BACKEND_TARGET, changeOrigin: true },
      '/login': { target: BACKEND_TARGET, changeOrigin: true },
      '^/[a-z0-9-]+/login(?:/.*)?$': { target: BACKEND_TARGET, changeOrigin: true },
      '/admin': { target: BACKEND_TARGET, changeOrigin: true },
      '/prototype': { target: BACKEND_TARGET, changeOrigin: true },
      '/website': { target: BACKEND_TARGET, changeOrigin: true },
    },
  },
});

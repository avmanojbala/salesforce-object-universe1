import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Dev only: forward /api to the local catalog server. Nothing leaves localhost.
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { '/api': 'http://127.0.0.1:3001' } },
});

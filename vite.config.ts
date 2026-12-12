import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base './' makes the build portable on GitHub Pages (user site or project site).
export default defineConfig({
  base: './',
  plugins: [react()],
  build: { chunkSizeWarningLimit: 2500, target: 'es2020' },
});

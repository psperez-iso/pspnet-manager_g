import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Base relativa './' para compatibilidad directa con GitHub Pages y subrutas estáticas
export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    target: 'es2022',
    sourcemap: false,
  },
});

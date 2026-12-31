import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { cltmprApiPlugin } from './vite-api-plugin.ts';

export default defineConfig({
  plugins: [react(), cltmprApiPlugin()],
  resolve: {
    alias: {
      '@shared': path.resolve(__dirname, 'shared'),
      '@': path.resolve(__dirname, 'src'),
    },
  },
  server: {
    port: 5173,
    host: true,
  },
  build: {
    target: 'esnext',
    outDir: 'dist',
    rollupOptions: {
      output: {
        manualChunks: {
          leaflet: ['leaflet'],
          'google-maps': ['@vis.gl/react-google-maps'],
          supabase: ['@supabase/supabase-js'],
        },
      },
    },
  },
});

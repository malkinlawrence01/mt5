import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@': path.resolve(__dirname, './src') } },
  server: {
    port: 5173,
    proxy: {
      '/auth': { target: 'http://localhost:4000', changeOrigin: true },
      '/accounts': { target: 'http://localhost:4000', changeOrigin: true },
      '/instruments': { target: 'http://localhost:4000', changeOrigin: true },
      '/market': { target: 'http://localhost:4000', changeOrigin: true },
      '/orders': { target: 'http://localhost:4000', changeOrigin: true },
      '/positions': { target: 'http://localhost:4000', changeOrigin: true },
      '/history': { target: 'http://localhost:4000', changeOrigin: true },
      '/settings': { target: 'http://localhost:4000', changeOrigin: true },
      '/notifications': { target: 'http://localhost:4000', changeOrigin: true },
      '/admin': { target: 'http://localhost:4000', changeOrigin: true },
      '/health': { target: 'http://localhost:4000', changeOrigin: true },
      '/ws': { target: 'ws://localhost:4000', ws: true },
    },
  },
  build: { outDir: 'dist', sourcemap: true },
});

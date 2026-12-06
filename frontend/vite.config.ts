import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The C++ simulation server listens on 127.0.0.1:18080. The dev server proxies
// REST and WebSocket traffic so the browser talks to a single origin (no CORS).
const ENGINE = process.env.VIRTUSIM_ENGINE ?? '127.0.0.1:18080';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': { target: `http://${ENGINE}`, changeOrigin: true },
      '/ws': { target: `ws://${ENGINE}`, ws: true },
    },
  },
  build: {
    target: 'es2022',
    sourcemap: true,
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (id.includes('three') || id.includes('@react-three')) return 'three-vendor';
          if (id.includes('recharts') || id.includes('d3-')) return 'charts-vendor';
          if (id.includes('framer-motion')) return 'motion-vendor';
          if (id.includes('lucide-react')) return 'icons-vendor';
          return 'react-vendor';
        },
      },
    },
  },
});

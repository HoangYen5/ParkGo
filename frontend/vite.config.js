import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    port: 5173,
    // Proxy tới PostgREST khi chạy kèm CSDL (VITE_API_URL=/api)
    proxy: {
      '/api': {
        target: process.env.POSTGREST_URL ?? 'http://localhost:3000',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
    },
  },
  build: {
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: { manualChunks: { three: ['three'] } },
    },
  },
});

import { defineConfig } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';

/**
 * HTTPS cho server dev: điện thoại chỉ cho dùng cảm biến chuyển động / la bàn / GPS
 * khi trang chạy trong "secure context" (HTTPS hoặc localhost).
 * Chứng chỉ tự ký → trình duyệt cảnh báo lần đầu, chọn "Nâng cao → Tiếp tục".
 *   npm run dev        → HTTPS (mặc định, dùng cho điện thoại)
 *   npm run dev:http   → HTTP thường (khung xem trước không chấp nhận chứng chỉ tự ký)
 */
export default defineConfig(({ mode }) => ({
  plugins: mode === 'http' ? [] : [basicSsl({ name: 'parkgo-dev', domains: ['localhost', '*.local'] })],
  server: {
    port: 5173,
    host: true, // mở trên mạng LAN để điện thoại cùng Wi-Fi truy cập
    // Proxy tới PostgREST khi chạy kèm CSDL (VITE_API_URL=/api)
    proxy: {
      '/api': {
        target: process.env.POSTGREST_URL ?? 'http://localhost:3000',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
    },
  },
  preview: { host: true },
  build: {
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: { manualChunks: { three: ['three'] } },
    },
  },
}));

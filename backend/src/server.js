import { createApp } from './app.js';

for (const key of ['DATABASE_URL', 'JWT_SECRET']) {
  if (!process.env[key]) { console.error(`Thiếu biến môi trường ${key} (xem backend/.env.example)`); process.exit(1); }
}

const port = Number(process.env.PORT ?? 3000);
createApp().listen(port, () => console.log(`ParkGo API: http://localhost:${port}/api  ·  tài liệu: /swagger.html`));

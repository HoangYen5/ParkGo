import express from 'express';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { authenticate } from './middleware/auth.js';
import { errorHandler, notFound } from './middleware/errors.js';
import { createApiRouter } from './routes/index.js';

/**
 * Lớp NGHIỆP VỤ của kiến trúc 3 lớp:
 *   Trình bày (frontend) --HTTP/JSON--> [Express: routes → controllers → services] --SQL--> Dữ liệu (PostGIS)
 */
export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));
  app.use((req, res, next) => { // log truy cập: Render Logs hiện từng request
    const t = Date.now();
    res.on('finish', () => console.log(`${req.method} ${req.originalUrl} ${res.statusCode} ${Date.now() - t}ms`));
    next();
  });

  app.use('/api', authenticate, createApiRouter(), notFound);

  // Bản build frontend (npm run build) — một service phục vụ cả web lẫn API khi deploy
  const dist = fileURLToPath(new URL('../../frontend/dist/', import.meta.url));
  if (existsSync(dist)) {
    app.use(express.static(dist));
    app.get('/{*path}', (_req, res) => res.sendFile('index.html', { root: dist }));
  }

  app.use(errorHandler);
  return app;
}

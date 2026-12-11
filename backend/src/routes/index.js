import { Router } from 'express';
import { requireRole } from '../middleware/auth.js';
import { pool } from '../db.js';
import { publicRoutes } from './publicRoutes.js';
import { operatorRoutes } from './operatorRoutes.js';
import { adminRoutes } from './adminRoutes.js';

const GROUPS = [
  { tag: 'Người dân (công khai)', role: null, routes: publicRoutes },
  { tag: 'Vận hành (operator)', role: 'operator', routes: operatorRoutes },
  { tag: 'Quản trị (gis_admin)', role: 'gis_admin', routes: adminRoutes },
];

/** Đăng ký mọi route từ các bảng định tuyến; nhóm cần quyền được gắn middleware requireRole */
export function createApiRouter() {
  const router = Router();
  router.get('/health', async (_req, res) => { await pool.query('SELECT 1'); res.json({ ok: true }); });
  // URL tương đối: đúng cả khi qua proxy Vite lẫn trên Render
  router.get('/openapi.json', (req, res) => res.json(openApiSpec(req.baseUrl)));
  for (const g of GROUPS) {
    for (const [method, path, handler] of g.routes) {
      router[method](path, ...(g.role ? [requireRole(g.role)] : []), handler);
    }
  }
  return router;
}

/** Tài liệu OpenAPI sinh từ chính bảng định tuyến → luôn khớp code */
function openApiSpec(serverUrl) {
  const paths = {};
  for (const g of GROUPS) {
    for (const [method, path, , summary, doc = {}] of g.routes) {
      const oaPath = path.replace(/:(\w+)/g, '{$1}');
      const parameters = [
        ...[...path.matchAll(/:(\w+)/g)].map(([, name]) => ({ name, in: 'path', required: true, schema: { type: 'string' } })),
        ...(doc.query ?? []).map((q) => ({ name: q.replace('*', ''), in: 'query', required: q.endsWith('*'), schema: { type: 'string' } })),
      ];
      paths[oaPath] ??= {};
      paths[oaPath][method] = {
        tags: [g.tag], summary, parameters,
        ...(g.role ? { security: [{ bearer: [] }] } : {}),
        ...(doc.body ? { requestBody: { content: { 'application/json': { example: doc.body } } } } : {}),
        responses: { 200: { description: 'OK' } },
      };
    }
  }
  return {
    openapi: '3.0.3',
    info: { title: 'ParkGo 3D API', version: '1.0.0', description: 'Lớp Nghiệp vụ: Express → hàm api.* trong PostgreSQL/PostGIS. Lấy JWT ở POST /auth/login rồi bấm Authorize.' },
    servers: [{ url: serverUrl }],
    components: { securitySchemes: { bearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } } },
    paths,
  };
}

import { CONFIG, IS_API_MODE } from '../config.js';
import { createPostgrestAdapter } from './adapters/postgrestAdapter.js';

/**
 * Chọn nguồn dữ liệu:
 *  - Có VITE_API_URL → PostgREST (PostGIS thật)
 *  - Không có        → engine cục bộ (demo offline, cùng hợp đồng dữ liệu)
 */
export async function createDataSource() {
  if (IS_API_MODE) return createPostgrestAdapter(CONFIG.apiUrl);
  const { createLocalAdapter } = await import('./adapters/localAdapter.js');
  return createLocalAdapter();
}

#!/bin/bash
# Khởi động trong container: [Postgres] → PostgREST → Caddy (tiến trình chính, giữ $PORT).
# Có DATABASE_URL (vd. Neon) → dùng DB ngoài, dữ liệu giữ lâu dài; không có → chạy Postgres ngay trong container.
set -euo pipefail
: "${JWT_SECRET:?thiếu JWT_SECRET}"
export PORT="${PORT:-8080}"

if [ -n "${DATABASE_URL:-}" ]; then
  # DATABASE_URL phải đăng nhập bằng role authenticator; JWT_SECRET phải trùng auth.settings.jwt_secret trong DB đó.
  DB_URI="$DATABASE_URL"
  echo ">> Dùng CSDL ngoài"
else
  : "${POSTGRES_PASSWORD:?thiếu POSTGRES_PASSWORD}" "${AUTHENTICATOR_PASSWORD:?thiếu AUTHENTICATOR_PASSWORD}"
  # Lần đầu, entrypoint của image chạy /docker-entrypoint-initdb.d/00_init.sh (schema + seed + đồng bộ JWT)
  # trên một server tạm chỉ nghe unix socket; server thật nghe TCP localhost → chờ TCP là chờ nạp xong.
  docker-entrypoint.sh postgres -c listen_addresses=localhost &
  until PGPASSWORD="$POSTGRES_PASSWORD" pg_isready -q -h localhost -U postgres -d parkgo; do sleep 2; done
  echo ">> CSDL trong container sẵn sàng"
  DB_URI="host=localhost dbname=parkgo user=authenticator password='${AUTHENTICATOR_PASSWORD}'"
fi

PGRST_DB_URI="$DB_URI" \
PGRST_DB_SCHEMAS=api \
PGRST_DB_ANON_ROLE=web_anon \
PGRST_DB_EXTRA_SEARCH_PATH=public \
PGRST_JWT_SECRET="$JWT_SECRET" \
PGRST_SERVER_HOST=127.0.0.1 \
PGRST_SERVER_PORT=3000 \
PGRST_OPENAPI_MODE=ignore-privileges \
PGRST_OPENAPI_SERVER_PROXY_URI="${RENDER_EXTERNAL_URL:-http://localhost:$PORT}/api" \
  postgrest &

exec caddy run --config /etc/caddy/Caddyfile --adapter caddyfile

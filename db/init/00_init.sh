#!/bin/bash
# Chạy tự động khi container PostGIS khởi tạo lần đầu: schema → hàm → API → phân quyền → dữ liệu
set -euo pipefail
for f in /parkgo/sql/*.sql /parkgo/seed/*.sql; do
  echo ">> $f"
  psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f "$f"
done

# Backend Express đăng nhập bằng role "authenticator"; bí mật JWT phải trùng JWT_SECRET của backend
psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
  -v pw="$AUTHENTICATOR_PASSWORD" -v secret="$JWT_SECRET" <<'SQL'
ALTER ROLE authenticator PASSWORD :'pw';
UPDATE auth.settings SET jwt_secret = :'secret';
SQL

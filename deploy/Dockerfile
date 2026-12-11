# ParkGo 3D — một container cho Render (gói free chỉ có web service, không có ổ đĩa):
#   PostgreSQL + PostGIS  (nội bộ, nạp lại từ db/sql + db/seed mỗi lần khởi động → demo luôn sạch)
#   PostgREST             (localhost:3000)
#   Caddy                 ($PORT: phục vụ web, chuyển /api → PostgREST — cùng hợp đồng VITE_API_URL=/api như khi dev)
# Build cục bộ: docker build -f deploy/Dockerfile -t parkgo .  →  docker run -p 8080:8080 -e PORT=8080 -e JWT_SECRET=... parkgo

FROM node:22-alpine AS web
WORKDIR /app
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN VITE_API_URL=/api npm run build

FROM postgis/postgis:16-3.4
COPY --from=postgrest/postgrest:v12.2.3 /bin/postgrest /usr/local/bin/postgrest
COPY --from=caddy:2 /usr/bin/caddy /usr/local/bin/caddy
COPY --from=web /app/dist /srv
COPY db/sql /parkgo/sql
COPY db/seed /parkgo/seed
COPY db/init/00_init.sh /docker-entrypoint-initdb.d/00_init.sh
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY deploy/start.sh /start.sh
ENV POSTGRES_DB=parkgo POSTGRES_USER=postgres
CMD ["bash", "/start.sh"]

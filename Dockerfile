# Gym System: API e telas num contêiner só. Guia: docs/setup/publicacao.md
FROM node:24.22.3-bookworm-slim AS telas
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend ./
RUN npm run build

FROM node:24.22.3-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production SERVIR_TELAS=true PORT=8080 \
    UPLOADS_DIR=/dados/uploads ANEXOS_DIR=/dados/anexos BACKUP_DIR=/dados/backups
# pg_dump 17 para a cópia diária do banco (repositório oficial do PostgreSQL).
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates postgresql-common \
 && /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y \
 && apt-get install -y --no-install-recommends postgresql-client-17 \
 && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY backend ./backend
COPY --from=telas /app/frontend/dist ./frontend/dist
RUN mkdir -p /dados && chown -R node:node /dados
USER node
VOLUME /dados
EXPOSE 8080
HEALTHCHECK --interval=60s --timeout=10s --start-period=40s \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+process.env.PORT+'/api/health/completo').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "backend/scripts/iniciarPublicado.js"]

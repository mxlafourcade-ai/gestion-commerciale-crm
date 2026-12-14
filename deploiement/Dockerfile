# syntax=docker/dockerfile:1
# Image de l'application : l'API (Fastify + Prisma) qui sert aussi l'application web construite.
# Construction depuis la racine du dépôt : docker compose s'en charge (voir docker-compose.yml).

# ---- Base commune : Node 22, OpenSSL (requis par les moteurs Prisma) et pnpm ----
FROM node:22-bookworm-slim AS base
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*
RUN npm install -g pnpm@10.28.0
WORKDIR /app

# ---- Construction : dépendances complètes, client Prisma, API compilée, application web ----
FROM base AS construction
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile
COPY apps/api apps/api
COPY apps/web apps/web
RUN pnpm --filter api exec prisma generate \
 && pnpm --filter api build \
 && pnpm --filter web build

# ---- Dépendances d'exécution de l'API seule (avec la commande prisma pour les migrations) ----
FROM base AS dependances
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile --filter api
COPY apps/api/prisma apps/api/prisma
# Génère le client et télécharge les moteurs Prisma pendant la construction, pas au démarrage du serveur.
RUN cd apps/api && pnpm exec prisma generate && pnpm exec prisma version

# ---- Image finale ----
FROM base AS execution
ENV NODE_ENV=production \
    PORT=3000 \
    SERVIR_FRONT=oui \
    AUDIO_DIR=/donnees/audio
COPY --from=dependances /app/node_modules ./node_modules
COPY --from=dependances /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=construction /app/apps/api/package.json ./apps/api/package.json
COPY --from=construction /app/apps/api/prisma ./apps/api/prisma
COPY --from=construction /app/apps/api/dist ./apps/api/dist
COPY --from=construction /app/apps/web/dist ./apps/web/dist
# Dossier des fichiers audio temporaires (monté sur un volume, jamais sauvegardé).
RUN mkdir -p /donnees/audio && chown -R node:node /donnees
USER node
WORKDIR /app/apps/api
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/sante').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# Au démarrage : applique les migrations de la base (sans rien effacer), puis lance l'API.
CMD ["sh", "-c", "node_modules/.bin/prisma migrate deploy && exec node dist/server.js"]

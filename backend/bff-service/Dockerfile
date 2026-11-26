# ─────────────────────────────────────────────
# Étape 1 : Build
# ─────────────────────────────────────────────
FROM node:20-alpine AS builder

WORKDIR /app

COPY package*.json ./
COPY tsconfig*.json ./
COPY nest-cli.json ./

RUN npm install --legacy-peer-deps

COPY src/ ./src/

RUN npm run build

# ─────────────────────────────────────────────
# Étape 2 : Production
# ─────────────────────────────────────────────
FROM node:20-alpine AS production

WORKDIR /app

COPY package*.json ./
RUN npm install --omit=dev --legacy-peer-deps
COPY --from=builder /app/dist ./dist

ENV NODE_ENV=production
ENV PORT=8084

EXPOSE 8084

CMD ["node", "dist/main"]

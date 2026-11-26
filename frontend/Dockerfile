# ---- Build stage ----
FROM node:22-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm install
COPY . .

# Flags Vite injectés au BUILD (Vite ne lit pas les variables au runtime).
# Tous ont une valeur par défaut conservant le comportement historique.
ARG VITE_BFF_URL=""
ARG VITE_BILLING_PROVIDER="sandbox"
ARG VITE_GOOGLE_SSO_ENABLED="false"
ENV VITE_BFF_URL=$VITE_BFF_URL
ENV VITE_BILLING_PROVIDER=$VITE_BILLING_PROVIDER
ENV VITE_GOOGLE_SSO_ENABLED=$VITE_GOOGLE_SSO_ENABLED

RUN npm run build

# ---- Runtime stage ----
# L'app est une app TanStack Start (SSR) : dist/client ne contient pas d'index.html,
# il faut donc servir le build via Vite (preview) et non via nginx.
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/tsconfig.json ./tsconfig.json
COPY --from=builder /app/vite.config.ts ./vite.config.ts
# Le plugin TanStack Start résout les entrées (router, routes) au démarrage de vite preview
COPY --from=builder /app/src ./src
EXPOSE 3000
CMD ["npx", "vite", "preview", "--host", "0.0.0.0", "--port", "3000", "--strictPort"]

// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - tanstackStart, viteReact, tailwindcss, tsConfigPaths, nitro (build-only using cloudflare as a default target),
//     componentTagger (dev-only), VITE_* env injection, @ path alias, React/TanStack dedupe,
//     error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";

// Cibles lues depuis l'environnement Node (injectées par docker-compose).
// Tout le trafic applicatif passe par la Gateway : un seul point de
// vérification JWT et d'application des règles de sécurité.
const GATEWAY_TARGET = process.env.GATEWAY_TARGET ?? "http://localhost:9999";
// /realms reste dirigé vers Keycloak : nécessaire au flux de navigateur
// Authorization Code + PKCE (échange de code et refresh).
const KEYCLOAK_TARGET = process.env.KEYCLOAK_TARGET ?? "http://localhost:8099";
// BFF optionnel (session HttpOnly). Cible par défaut locale, prête pour le
// chantier BFF sans casser le développement actuel.
const BFF_TARGET = process.env.BFF_TARGET ?? "http://localhost:8084";

const proxy = {
  // BFF (lorsqu'il est déployé) : session côté serveur, cookies HttpOnly.
  "/bff": { target: BFF_TARGET, changeOrigin: true },
  // Déclaré AVANT "/api" : sinon le préfixe générique capturerait /api/v1/ai/**.
  "/api/v1/ai": { target: GATEWAY_TARGET, changeOrigin: true },
  // API versionnée d'identité (/api/v1/me/profile, ...) via la Gateway.
  "/api": { target: GATEWAY_TARGET, changeOrigin: true },
  // Routes historiques profil-ms : désormais acheminées par la Gateway également.
  "/utilisateurs": { target: GATEWAY_TARGET, changeOrigin: true },
  "/analyses": { target: GATEWAY_TARGET, changeOrigin: true },
  "/alertes": { target: GATEWAY_TARGET, changeOrigin: true },
  "/welcome": { target: GATEWAY_TARGET, changeOrigin: true },
  // Routes routine-ms via la Gateway.
  "/routines": { target: GATEWAY_TARGET, changeOrigin: true },
  "/health": { target: GATEWAY_TARGET, changeOrigin: true },
  // Exception volontaire : Token endpoint/keycloak pour PKCE côté navigateur.
  "/realms": { target: KEYCLOAK_TARGET, changeOrigin: true },
};

export default defineConfig({
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
  vite: {
    server: {
      port: 3000,
      strictPort: false,
      proxy,
    },
    preview: {
      port: 3000,
      strictPort: false,
      proxy,
    },
  },
});

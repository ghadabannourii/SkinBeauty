// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - tanstackStart, viteReact, tailwindcss, tsConfigPaths, nitro (build-only using cloudflare as a default target),
//     componentTagger (dev-only), VITE_* env injection, @ path alias, React/TanStack dedupe,
//     error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";

// Cibles des microservices : localhost en dev, noms de conteneurs Docker en prod.
const PROFIL_TARGET = process.env.PROFIL_API_TARGET ?? "http://localhost:8081";
const ROUTINE_TARGET = process.env.ROUTINE_API_TARGET ?? "http://localhost:3001";
const KEYCLOAK_TARGET = process.env.KEYCLOAK_TARGET ?? "http://localhost:8099";
// Le chatbot passe par la Gateway (9999), contrairement aux proxys historiques
// qui contournent la passerelle pour profil-ms / routine-ms.
const AI_TARGET = process.env.AI_API_TARGET ?? "http://localhost:9999";

const proxy = {
  // Proxy vers profil-ms (évite les problèmes CORS)
  "/utilisateurs": { target: PROFIL_TARGET, changeOrigin: true },
  "/analyses": { target: PROFIL_TARGET, changeOrigin: true },
  "/alertes": { target: PROFIL_TARGET, changeOrigin: true },
  "/welcome": { target: PROFIL_TARGET, changeOrigin: true },
  // Déclaré AVANT "/api" : sinon le préfixe générique capturerait /api/v1/ai/**.
  "/api/v1/ai": { target: AI_TARGET, changeOrigin: true },
  // API versionnée d'identité (/api/v1/me/profile). Temporaire : bascule
  // vers la Gateway seule en phase 8 (suppression des proxys contournants).
  "/api": { target: PROFIL_TARGET, changeOrigin: true },
  // Proxy vers routine-ms
  "/routines": { target: ROUTINE_TARGET, changeOrigin: true },
  "/health": { target: ROUTINE_TARGET, changeOrigin: true },
  // Proxy vers Keycloak (évite les erreurs CORS depuis le browser)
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

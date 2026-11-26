import { defineConfig } from "@playwright/test";

/**
 * Configuration E2E — le serveur Vite est lancé sur l'origine utilisée par les
 * tests. Les proxys de vite.config.ts nécessitent les services Docker démarrés.
 *
 * Les variables VITE_* injectées ici rendent les tests déterministes : le flux
 * ROPC est désactivé et l'affichage du bouton Google suit la variable documentée
 * VITE_GOOGLE_SSO_ENABLED.
 */
const baseURL = "http://127.0.0.1:3000";
const googleSsoEnabled = process.env.VITE_GOOGLE_SSO_ENABLED === "true";

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: "list",
  use: {
    baseURL,
    viewport: { width: 1280, height: 800 },
    trace: "on-first-retry",
  },
  webServer: {
    command: "npm run dev -- --host 127.0.0.1 --port 3000",
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: {
      VITE_ENABLE_ROPC_LOGIN: "false",
      VITE_GOOGLE_SSO_ENABLED: String(googleSsoEnabled),
      VITE_KEYCLOAK_REALM: "SkinBeautyRealm",
      VITE_KEYCLOAK_CLIENT_ID: "skinbeauty-frontend",
    },
  },
});

import path from "node:path";
import { defineConfig } from "vitest/config";

/**
 * Configuration de test dédiée : elle ne charge PAS le plugin Lovable/TanStack
 * de vite.config.ts (réservé au build SSR), afin que les tests restent rapides
 * et déterministes.
 */
export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(__dirname, "./src") },
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
    clearMocks: true,
    coverage: {
      provider: "v8",
      reporter: ["text", "html"],
      reportsDirectory: "./coverage",
      include: [
        "src/lib/api.ts",
        "src/lib/keycloak.ts",
        "src/hooks/use-auth.ts",
        "src/components/skin-beauty/RequireAuth.tsx",
      ],
    },
  },
});

/**
 * E2E — L'exécution nécessite les services Docker démarrés et des comptes de test
 * pour les parcours authentifiés manuels. Les tests ci-dessous ne utilisent aucun
 * token/secret : ils vérifient le garde d'UI et les 401 des lectures réelles.
 * Aucune génération IA n'est déclenchée ni validée ici.
 */
import { expect, test, type Page } from "@playwright/test";

async function expectLoginGate(page: Page) {
  await expect(page.getByRole("heading", { name: "Connexion requise" })).toBeVisible();
  await expect(page.getByRole("link", { name: /SE CONNECTER/ })).toHaveAttribute("href", "/auth");
}

test("la page d'analyse masque le formulaire tant que l'identité n'est pas résolue", async ({
  page,
}) => {
  await page.goto("/analysis");
  await expectLoginGate(page);
  await expect(page.getByRole("heading", { name: "Nouvelle analyse" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Soumettre l'analyse/ })).toHaveCount(0);
});

test("la page d'analyse conserve son titre documentaire sans afficher de données", async ({
  page,
}) => {
  await page.goto("/analysis");
  await expect(page).toHaveTitle(/Analyse cutanée — SkinBeauty/);
  await expect(page.getByText("Historique des analyses")).toHaveCount(0);
});

test("GET /analyses refuse un appel sans session", async ({ page }) => {
  const response = await page.request.get("/analyses");
  expect(response.status()).toBe(401);
});

test("GET /api/v1/me/profile refuse un appel sans session", async ({ page }) => {
  const response = await page.request.get("/api/v1/me/profile");
  expect(response.status()).toBe(401);
});

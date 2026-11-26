/**
 * E2E — L'exécution nécessite les services Docker démarrés et des comptes de test
 * pour les parcours authentifiés manuels. Aucun token ni secret réel n'est utilisé :
 * on vérifie le garde d'UI et les refus 401 des endpoints, sans déclencher ni
 * prétendre valider une génération de routine par l'IA.
 */
import { expect, test, type Page } from "@playwright/test";

async function expectLoginGate(page: Page) {
  await expect(page.getByRole("heading", { name: "Connexion requise" })).toBeVisible();
  await expect(page.getByRole("link", { name: /SE CONNECTER/ })).toHaveAttribute("href", "/auth");
}

test("la routine est masquée aux visiteurs non connectés", async ({ page }) => {
  await page.goto("/routine");
  await expectLoginGate(page);
  await expect(page.getByRole("button", { name: /Régénérer/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Modifier étapes/ })).toHaveCount(0);
});

test("le lien de navigation « Ritual » n'apparaît pas sur la page marketing", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Ritual", exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Rituals", exact: true })).toBeVisible();
});

test("GET /routines refuse un appel sans session", async ({ page }) => {
  const response = await page.request.get("/routines");
  expect(response.status()).toBe(401);
});

test("POST /routines/generate refuse un appel sans session", async ({ page }) => {
  const response = await page.request.post("/routines/generate", { data: {} });
  expect(response.status()).toBe(401);
});

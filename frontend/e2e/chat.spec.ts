/**
 * E2E — L'exécution nécessite les services Docker démarrés et des comptes de test
 * pour les parcours authentifiés manuels. Aucun token ni secret réel n'est utilisé.
 * Les tests vérifient le garde d'UI et les 401 de l'API IA : ils ne valident aucune
 * génération de réponse, citation ou source.
 */
import { expect, test, type Page } from "@playwright/test";

async function expectLoginGate(page: Page) {
  await expect(page.getByRole("heading", { name: "Connexion requise" })).toBeVisible();
  await expect(page.getByRole("link", { name: /SE CONNECTER/ })).toHaveAttribute("href", "/auth");
}

test("le chat masque le composeur tant que l'identité n'est pas résolue", async ({ page }) => {
  await page.goto("/chat");
  await expectLoginGate(page);
  await expect(page.getByRole("textbox", { name: "Message" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Envoyer" })).toHaveCount(0);
});

test("la page chat expose son titre sans conversation visible", async ({ page }) => {
  await page.goto("/chat");
  await expect(page).toHaveTitle(/Assistant IA — SkinBeauty/);
  await expect(page.getByText("Conversations")).toHaveCount(0);
});

test("la liste des conversations refuse un appel sans session", async ({ page }) => {
  const response = await page.request.get(
    "/api/v1/ai/conversations?page=1&pageSize=20&archived=false",
  );
  expect(response.status()).toBe(401);
});

test("POST /api/v1/ai/chat refuse un appel sans session", async ({ page }) => {
  const response = await page.request.post("/api/v1/ai/chat", {
    data: { message: "question cosmétique générale", language: "fr" },
  });
  expect(response.status()).toBe(401);
});

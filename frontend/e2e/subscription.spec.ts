/**
 * E2E — L'exécution nécessite les services Docker démarrés et des comptes de test
 * pour les parcours authentifiés manuels. Aucun token ni secret réel n'est utilisé.
 * Les tests vérifient le garde d'UI et les 401 des endpoints de facturation :
 * aucun paiement, checkout ou activation Premium n'est simulé.
 */
import { expect, test, type Page } from "@playwright/test";

async function expectLoginGate(page: Page) {
  await expect(page.getByRole("heading", { name: "Connexion requise" })).toBeVisible();
  await expect(page.getByRole("link", { name: /SE CONNECTER/ })).toHaveAttribute("href", "/auth");
}

test("la page Premium masque le catalogue et le checkout aux visiteurs", async ({ page }) => {
  await page.goto("/subscription");
  await expectLoginGate(page);
  await expect(page.getByRole("button", { name: /Souscrire à Premium/ })).toHaveCount(0);
  await expect(page.getByText("Historique des paiements")).toHaveCount(0);
});

test("la page Premium expose son titre sans accorder d'accès", async ({ page }) => {
  await page.goto("/subscription");
  await expect(page).toHaveTitle(/Abonnement — SkinBeauty/);
  await expect(page.getByText("Premium actif")).toHaveCount(0);
});

test("GET /api/v1/billing/plans refuse un appel sans session", async ({ page }) => {
  const response = await page.request.get("/api/v1/billing/plans");
  expect(response.status()).toBe(401);
});

test("les lectures administratives de facturation refusent un appel sans session", async ({
  page,
}) => {
  const subscriptions = await page.request.get("/api/v1/admin/billing/subscriptions");
  const payments = await page.request.get("/api/v1/admin/billing/payments");
  expect(subscriptions.status()).toBe(401);
  expect(payments.status()).toBe(401);
});

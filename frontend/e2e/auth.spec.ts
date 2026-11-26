/**
 * E2E — L'exécution nécessite les services Docker démarrés (Keycloak inclus)
 * et des comptes de test pour les parcours authentifiés manuels.
 * Ces tests vérifient uniquement des états d'UI et des redirections publiques :
 * aucun token ni secret réel n'est utilisé, aucun flux Google réussi n'est simulé.
 */
import { expect, test } from "@playwright/test";

test("l'entrée de l'accueil ouvre la page de connexion", async ({ page }) => {
  await page.goto("/");

  const enter = page.getByRole("link", { name: "ENTER" });
  await expect(enter).toHaveAttribute("href", "/auth");
  await enter.click();

  await expect(page).toHaveURL(/\/auth$/);
  await expect(page.getByRole("heading", { name: /Bienvenue|Rejoignez SkinBeauty/ })).toBeVisible();
});

test("le bouton Keycloak démarre une redirection OIDC vers le realm", async ({ page }) => {
  await page.goto("/auth");

  const login = page.getByRole("button", { name: /Se connecter avec Keycloak/ });
  await expect(login).toBeVisible();
  await login.click();

  // On vérifie la destination, pas une authentification réussie.
  await expect(page).toHaveURL(/\/realms\/SkinBeautyRealm\/protocol\/openid-connect\/auth/);
});

test("le lien « Mot de passe oublié » cible l'endpoint Keycloak du proxy /realms", async ({
  page,
}) => {
  await page.goto("/auth");

  const reset = page.getByRole("link", { name: "Mot de passe oublié" });
  await expect(reset).toHaveAttribute(
    "href",
    /\/realms\/SkinBeautyRealm\/protocol\/openid-connect\/login-actions\/reset-credentials/,
  );
});

test("Google reste désactivé et n'est visible que si la variable est activée", async ({ page }) => {
  await page.goto("/auth");

  await expect(page.getByText(/fournisseur d'identité Google n'est pas configuré/)).toBeVisible();

  const google = page.getByRole("button", { name: "Connexion Google", includeHidden: true });
  await expect(google).toBeDisabled();
  if (process.env.VITE_GOOGLE_SSO_ENABLED === "true") {
    await expect(google).toBeVisible();
  } else {
    await expect(google).toBeHidden();
  }
});

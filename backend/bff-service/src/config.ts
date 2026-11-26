/**
 * Configuration du BFF-lite SkinBeauty.
 *
 * Aucune valeur sensible n'est lue ici : le client est PUBLIC (PKCE côté
 * navigateur), il n'y a donc aucun secret client à transmettre à Keycloak.
 */

/** Nom du cookie opaque : le navigateur ne voit jamais les tokens. */
export const SESSION_COOKIE_NAME = "skinbeauty_bff_session";

/** Durée de vie de la session BFF (et du cookie), en secondes. */
export const SESSION_TTL_SECONDS = 3600;

export const DEFAULT_CLIENT_ID = "skinbeauty-frontend";
export const DEFAULT_ISSUER = "http://localhost:8099/realms/SkinBeautyRealm";
export const DEFAULT_GATEWAY_URL = "http://gateway:9999";

/** Issuer complet du realm (ex. http://localhost:8099/realms/SkinBeautyRealm). */
export function getIssuer(): string {
  return (process.env.KEYCLOAK_ISSUER || process.env.Keycloak__Issuer || DEFAULT_ISSUER).replace(
    /\/+$/,
    "",
  );
}

export function getClientId(): string {
  return process.env.KEYCLOAK_CLIENT_ID || DEFAULT_CLIENT_ID;
}

/** Gateway : les deux notations sont acceptées (Docker / classique). */
export function getGatewayUrl(): string {
  return (process.env.Gateway__Url || process.env.GATEWAY_URL || DEFAULT_GATEWAY_URL).replace(
    /\/+$/,
    "",
  );
}

/** `Secure` uniquement en production : HTTP local doit rester utilisable. */
export function isProduction(): boolean {
  return process.env.NODE_ENV === "production";
}

export function tokenEndpoint(): string {
  return `${getIssuer()}/protocol/openid-connect/token`;
}

export function logoutEndpoint(): string {
  return `${getIssuer()}/protocol/openid-connect/logout`;
}

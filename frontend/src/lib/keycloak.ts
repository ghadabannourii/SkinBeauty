/**
 * Intégration Keycloak — SkinBeauty Frontend
 *
 * Gère l'authentification via Keycloak (OIDC/OAuth2).
 * Les tokens JWT sont stockés en mémoire (pas localStorage pour la sécurité).
 *
 * Realm       : SkinBeautyRealm
 * Client      : skinbeauty-frontend (public, PKCE)
 * Keycloak URL: http://localhost:8099
 *
 * Rôles utilisés côté Gateway :
 *   - realm role "user"  → ROLE_USER  (lecture)
 *   - realm role "admin" → ROLE_ADMIN (écriture)
 */

const KEYCLOAK_URL = import.meta.env.VITE_KEYCLOAK_URL ?? "";
const REALM = import.meta.env.VITE_KEYCLOAK_REALM ?? "SkinBeautyRealm";
const CLIENT_ID = import.meta.env.VITE_KEYCLOAK_CLIENT_ID ?? "skinbeauty-frontend";
/** Origine de la page d'accueil de l'application (doit être déclarée dans Keycloak). */
export const AUTH_CALLBACK_PATH = "/auth-callback";
const PKCE_STORAGE_KEY = "skinbeauty.pkce";
const PKCE_MAX_AGE_MS = 10 * 60 * 1000;

// ─── Token store en mémoire (plus sûr que localStorage) ──────────────────────

let _accessToken: string | null = null;
let _refreshToken: string | null = null;
let _tokenExpiry: number = 0;

export interface KeycloakTokens {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  token_type: string;
}

export interface KeycloakUserInfo {
  sub: string;
  preferred_username: string;
  email: string;
  name: string;
  realm_access: { roles: string[] };
}

// ─── API Keycloak ─────────────────────────────────────────────────────────────

const TOKEN_URL = `${KEYCLOAK_URL}/realms/${REALM}/protocol/openid-connect/token`;
const USERINFO_URL = `${KEYCLOAK_URL}/realms/${REALM}/protocol/openid-connect/userinfo`;
const LOGOUT_URL = `${KEYCLOAK_URL}/realms/${REALM}/protocol/openid-connect/logout`;

// ─── Autorisation OIDC + PKCE (flux recommandé) ──────────────────────────────
// Les secrets d'échange (code_verifier, state) vivent en sessionStorage et sont
// supprimés dès le retour de Keycloak. Les tokens, eux, restent en mémoire.

export type AuthFlowMode = "login" | "register";

export interface PkceChallenge {
  verifier: string;
  state: string;
  challenge: string;
}

export interface PkceSession {
  verifier: string;
  state: string;
  mode: AuthFlowMode;
  createdAt: number;
}

export interface AuthorizationUrlOptions {
  mode: AuthFlowMode;
  state: string;
  challenge: string;
  redirectUri: string;
}

function toBase64Url(bytes: Uint8Array): string {
  const binary = Array.from(bytes, (byte) => String.fromCharCode(byte)).join("");
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Génère un `code_verifier` aléatoire (RFC 7636, 32 octets minimum). */
export function createCodeVerifier(
  random: Uint8Array = crypto.getRandomValues(new Uint8Array(32)),
): string {
  if (random.length < 32) throw new Error("code_verifier trop court");
  return toBase64Url(random);
}

/** Dérive le `code_challenge` S256 ; aucun secret n'est envoyé à Keycloak. */
export async function createCodeChallenge(verifier: string): Promise<string> {
  if (typeof crypto === "undefined" || !crypto.subtle) {
    throw new Error("WebCrypto requis pour PKCE (S256)");
  }
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return toBase64Url(new Uint8Array(digest));
}

/** URL publique vers Keycloak. `mode=register` ouvre la page d'inscription réelle. */
export function buildAuthorizationUrl({
  mode,
  state,
  challenge,
  redirectUri,
}: AuthorizationUrlOptions): string {
  const endpoint = mode === "register" ? "registrations" : "auth";
  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "openid profile email roles",
    code_challenge: challenge,
    code_challenge_method: "S256",
    state,
  });
  return `${KEYCLOAK_URL}/realms/${REALM}/protocol/openid-connect/${endpoint}?${params}`;
}

/** URI de retour : configurable en build, sinon déduite de l'origine courante. */
export function getRedirectUri(): string {
  const configured = import.meta.env.VITE_AUTH_REDIRECT_URI;
  if (configured) return configured;
  if (typeof window !== "undefined" && window.location?.origin) {
    return `${window.location.origin}${AUTH_CALLBACK_PATH}`;
  }
  return `http://localhost:8083${AUTH_CALLBACK_PATH}`;
}

/** Vérifie l'anti-CSRF `state` et la fraîcheur de la session PKCE. */
export function isValidPkceState(
  stored: PkceSession | null,
  returnedState: string | null,
  now: number = Date.now(),
): boolean {
  if (!stored || !returnedState) return false;
  if (stored.state !== returnedState) return false;
  return now - stored.createdAt <= PKCE_MAX_AGE_MS && now >= stored.createdAt;
}

/** Démarre une connexion ou une inscription via le serveur d'identité. */
export async function startAuthorizationFlow(mode: AuthFlowMode): Promise<void> {
  const verifier = createCodeVerifier();
  const state = toBase64Url(crypto.getRandomValues(new Uint8Array(24)));
  const challenge = await createCodeChallenge(verifier);
  const redirectUri = getRedirectUri();
  const session: PkceSession = { verifier, state, mode, createdAt: Date.now() };
  sessionStorage.setItem(PKCE_STORAGE_KEY, JSON.stringify(session));
  window.location.assign(buildAuthorizationUrl({ mode, state, challenge, redirectUri }));
}

function storeTokens(tokens: KeycloakTokens): void {
  _accessToken = tokens.access_token;
  _refreshToken = tokens.refresh_token;
  _tokenExpiry = Date.now() + tokens.expires_in * 1000 - 10000; // -10s marge
}

/** Échange le code d'autorisation contre des tokens ; le verifier prouve PKCE. */
export async function completeAuthorizationFlow(
  code: string,
  state: string,
): Promise<KeycloakTokens> {
  const raw = sessionStorage.getItem(PKCE_STORAGE_KEY);
  sessionStorage.removeItem(PKCE_STORAGE_KEY);
  let stored: PkceSession | null = null;
  if (raw) {
    try {
      stored = JSON.parse(raw) as PkceSession;
    } catch {
      stored = null;
    }
  }
  if (!isValidPkceState(stored, state)) {
    throw new Error("État PKCE invalide ou expiré — réessayez de vous connecter");
  }
  if (!stored) throw new Error("Session PKCE introuvable");

  const params = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: CLIENT_ID,
    code,
    redirect_uri: getRedirectUri(),
    code_verifier: stored.verifier,
  });
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: params.toString(),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error_description ?? "Échange du code d'autorisation refusé");
  }
  const tokens = (await res.json()) as KeycloakTokens;
  storeTokens(tokens);
  return tokens;
}

/**
 * Identifiant envoyé à Keycloak en mode ROPC démonstration.
 *
 * Keycloak accepte ici l'email complet (`loginWithEmailAllowed`) : couper avant
 * le `@` renvoie un 401 pour les comptes dont le username est l'email. Un
 * username sans `@` est laissé intact pour les comptes historiques (alice…).
 */
export function normalizeRopcUsername(identifier: string): string {
  return identifier.trim();
}

/**
 * Connexion avec username + password (Resource Owner Password Credentials).
 * LEGACY : conservé uniquement pour les scripts de démonstration locale avec
 * `VITE_ENABLE_ROPC_LOGIN=true`. L'UI de production utilise le flux
 * Authorization Code + PKCE (startAuthorizationFlow/completeAuthorizationFlow).
 */
export async function login(username: string, password: string): Promise<KeycloakTokens> {
  const params = new URLSearchParams({
    grant_type: "password",
    client_id: CLIENT_ID,
    username,
    password,
    scope: "openid profile email",
  });

  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: params.toString(),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error_description ?? "Identifiants incorrects");
  }

  const tokens: KeycloakTokens = await res.json();
  storeTokens(tokens);

  return tokens;
}

/**
 * Rafraîchissement automatique du token avant expiration.
 */
export async function refreshToken(): Promise<void> {
  if (!_refreshToken) return;

  const params = new URLSearchParams({
    grant_type: "refresh_token",
    client_id: CLIENT_ID,
    refresh_token: _refreshToken,
  });

  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: params.toString(),
  });

  if (res.ok) {
    const tokens: KeycloakTokens = await res.json();
    storeTokens(tokens);
  } else {
    // Token expiré — forcer reconnexion
    logout();
  }
}

/** Déconnexion — révocation du refresh token et nettoyage. */
export async function logout(): Promise<void> {
  if (_refreshToken) {
    const params = new URLSearchParams({
      client_id: CLIENT_ID,
      refresh_token: _refreshToken,
    });
    await fetch(LOGOUT_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: params.toString(),
    }).catch(() => {});
  }
  _accessToken = null;
  _refreshToken = null;
  _tokenExpiry = 0;
}

/**
 * Retourne le token d'accès courant, en le rafraîchissant si nécessaire.
 * À injecter dans les headers Authorization: Bearer <token>
 */
export async function getAccessToken(): Promise<string | null> {
  if (!_accessToken) return null;

  // Si le token expire dans moins de 10s, on le rafraîchit
  if (Date.now() > _tokenExpiry) {
    await refreshToken();
  }

  return _accessToken;
}

/** Retourne les informations de l'utilisateur connecté depuis Keycloak. */
export async function getUserInfo(): Promise<KeycloakUserInfo | null> {
  const token = await getAccessToken();
  if (!token) return null;

  const res = await fetch(USERINFO_URL, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!res.ok) return null;
  return res.json();
}

/** Vérifie si l'utilisateur est actuellement connecté. */
export function isAuthenticated(): boolean {
  return !!_accessToken && Date.now() < _tokenExpiry + 10000;
}

/** Décode le payload JWT (sans vérification de signature — côté client). */
export function decodeJwtPayload(token: string): Record<string, unknown> {
  try {
    const payload = token.split(".")[1];
    return JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/")));
  } catch {
    return {};
  }
}

/** Retourne les rôles realm de l'utilisateur connecté. */
export function getUserRoles(): string[] {
  if (!_accessToken) return [];
  const payload = decodeJwtPayload(_accessToken);
  const realmAccess = payload.realm_access as { roles?: string[] } | undefined;
  return realmAccess?.roles ?? [];
}

/** Vérifie si l'utilisateur a un rôle donné. */
export function hasRole(role: string): boolean {
  return getUserRoles().includes(role);
}

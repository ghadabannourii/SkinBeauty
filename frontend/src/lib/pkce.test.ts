import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  AUTH_CALLBACK_PATH,
  buildAuthorizationUrl,
  completeAuthorizationFlow,
  createCodeChallenge,
  createCodeVerifier,
  isValidPkceState,
  getRedirectUri,
  normalizeRopcUsername,
  type PkceSession,
} from "./keycloak";

describe("Keycloak — identifiant ROPC démonstration", () => {
  it("conserve l'email complet attendu par le realm", () => {
    expect(normalizeRopcUsername("  pkce.test@skinbeauty.tn  ")).toBe("pkce.test@skinbeauty.tn");
  });

  it("conserve un username sans @ (comptes historiques)", () => {
    expect(normalizeRopcUsername("alice")).toBe("alice");
  });
});

describe("Keycloak — Authorization Code + PKCE", () => {
  const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
  const session: PkceSession = {
    verifier,
    state: "state-123",
    mode: "register",
    createdAt: Date.now(),
  };

  beforeEach(() => {
    sessionStorage.clear();
    globalThis.fetch = vi.fn() as unknown as typeof fetch;
  });

  it("génère un verifier aléatoire encodé en base64url", () => {
    const bytes = new Uint8Array(32).fill(255);
    const generated = createCodeVerifier(bytes);
    expect(generated).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(generated).not.toContain("=");
    expect(generated.length).toBe(43);
  });

  it("dérive le challenge S256 de la RFC 7636", async () => {
    await expect(createCodeChallenge(verifier)).resolves.toBe(
      "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
    );
  });

  it("utilise l'endpoint d'inscription pour créer un vrai compte Keycloak", () => {
    const url = new URL(
      buildAuthorizationUrl({
        mode: "register",
        state: "state-123",
        challenge: "challenge",
        redirectUri: "http://localhost:8083/auth-callback",
      }),
      "http://localhost",
    );
    expect(url.pathname).toContain("/protocol/openid-connect/registrations");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("code_challenge")).toBe("challenge");
    expect(url.searchParams.get("state")).toBe("state-123");
    expect(url.searchParams.get("redirect_uri")).toBe("http://localhost:8083/auth-callback");
  });

  it("utilise l'endpoint d'autorisation pour la connexion", () => {
    const url = buildAuthorizationUrl({
      mode: "login",
      state: "s",
      challenge: "c",
      redirectUri: "http://localhost:8083/auth-callback",
    });
    expect(url).toContain("/protocol/openid-connect/auth?");
    expect(url).toContain("scope=openid+profile+email+roles");
  });

  it("la valeur de retour déclarée par défaut correspond à la route callback", () => {
    expect(getRedirectUri()).toBe(`${window.location.origin}${AUTH_CALLBACK_PATH}`);
    expect(AUTH_CALLBACK_PATH).toBe("/auth-callback");
  });

  it("rejette un state absent, différent ou expiré", () => {
    expect(isValidPkceState(session, null)).toBe(false);
    expect(isValidPkceState(session, "autre")).toBe(false);
    expect(isValidPkceState(session, "state-123", session.createdAt + 11 * 60 * 1000)).toBe(false);
    expect(isValidPkceState(session, "state-123")).toBe(true);
  });

  it("échange le code avec le code_verifier et consomme la session PKCE", async () => {
    sessionStorage.setItem("skinbeauty.pkce", JSON.stringify(session));
    vi.mocked(fetch).mockResolvedValue(
      new Response(
        JSON.stringify({
          access_token: "access",
          refresh_token: "refresh",
          expires_in: 3600,
          token_type: "Bearer",
        }),
        { status: 200 },
      ),
    );

    const tokens = await completeAuthorizationFlow("code-abc", "state-123");

    expect(tokens.access_token).toBe("access");
    const [url, init] = vi.mocked(fetch).mock.calls[0] as [string, RequestInit];
    expect(url).toContain("/protocol/openid-connect/token");
    const body = new URLSearchParams(init.body as string);
    expect(body.get("grant_type")).toBe("authorization_code");
    expect(body.get("code")).toBe("code-abc");
    expect(body.get("code_verifier")).toBe(verifier);
    expect(sessionStorage.getItem("skinbeauty.pkce")).toBeNull();
  });

  it("refuse l'échange si le state ne correspond pas et ne garde aucun secret", async () => {
    sessionStorage.setItem("skinbeauty.pkce", JSON.stringify(session));

    await expect(completeAuthorizationFlow("code-abc", "state-attaquant")).rejects.toThrow(
      /État PKCE invalide/,
    );
    expect(fetch).not.toHaveBeenCalled();
    expect(sessionStorage.getItem("skinbeauty.pkce")).toBeNull();
  });
});

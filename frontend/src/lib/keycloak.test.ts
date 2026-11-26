import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const BFF = "http://bff.test";

describe("Keycloak — chemin BFF derrière VITE_BFF_URL", () => {
  beforeEach(() => {
    sessionStorage.clear();
    vi.stubEnv("VITE_BFF_URL", BFF);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("poste les vrais tokens après PKCE et restaure la session après F5", async () => {
    // Module neuf : le store mémoire est vide, comme après un rechargement.
    vi.resetModules();
    const { completeAuthorizationFlow } = await import("./keycloak");
    sessionStorage.setItem(
      "skinbeauty.pkce",
      JSON.stringify({
        verifier: "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk",
        state: "state-bff",
        mode: "login",
        createdAt: Date.now(),
      }),
    );

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            access_token: "access-keycloak",
            refresh_token: "refresh-keycloak",
            expires_in: 3600,
            token_type: "Bearer",
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);

    const tokens = await completeAuthorizationFlow("code-abc", "state-bff");

    expect(tokens.access_token).toBe("access-keycloak");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [url, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(url).toBe(`${BFF}/auth/session`);
    expect(init.method).toBe("POST");
    expect(init.credentials).toBe("include");
    expect(JSON.parse(init.body as string)).toMatchObject({
      accessToken: "access-keycloak",
      refreshToken: "refresh-keycloak",
    });

    // F5 : nouveau module, cookie BFF toujours valide côté serveur.
    vi.resetModules();
    const reloaded = await import("./keycloak");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            authenticated: true,
            accessToken: "access-keycloak",
            expiresAt: Date.now() + 3_600_000,
          }),
          { status: 200 },
        ),
      ),
    );

    await expect(reloaded.restoreSessionFromBff()).resolves.toBe(true);
    await expect(reloaded.getAccessToken()).resolves.toBe("access-keycloak");
  });
});

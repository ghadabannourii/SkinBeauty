import { beforeEach, describe, expect, it, vi } from "vitest";
import { getAccessToken } from "./keycloak";
import { configApi, formatAlerteDate, meApi, utilisateurApi } from "./api";

vi.mock("./keycloak", () => ({
  getAccessToken: vi.fn(),
}));

const tokenMock = vi.mocked(getAccessToken);
const fetchMock = vi.fn();

describe("couche API — transport et identité", () => {
  beforeEach(() => {
    tokenMock.mockResolvedValue("jwt-de-test");
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    fetchMock.mockReset();
  });

  it("gère une réponse 204 sans lever de SyntaxError sur res.json()", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));

    await expect(utilisateurApi.delete(3)).resolves.toBeUndefined();

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("/utilisateurs/3");
    expect(init.method).toBe("DELETE");
  });

  it("injecte le JWT sur DELETE (anciennement appel fetch brut sans token)", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));

    await utilisateurApi.delete(3);

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer jwt-de-test");
  });

  it("lève une erreur lisible sur une réponse en échec", async () => {
    fetchMock.mockResolvedValue(new Response("accès refusé", { status: 403 }));

    await expect(meApi.getProfile()).rejects.toThrow("403: accès refusé");
  });

  it("getWelcome renvoie du texte brut et reste authentifié", async () => {
    fetchMock.mockResolvedValue(new Response("Bienvenue", { status: 200 }));

    await expect(configApi.getWelcome()).resolves.toBe("Bienvenue");

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer jwt-de-test");
  });

  it("meApi n'envoie AUCUN userId : l'identité vient du JWT côté backend", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ id: 7, typePeau: "III" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const profil = await meApi.getProfile();

    expect(profil.id).toBe(7);
    const [url] = fetchMock.mock.calls[0] as [string];
    expect(url).toBe("/api/v1/me/profile");
  });

  it("formate la date d'alerte renvoyée par profil-ms (dateCreation)", () => {
    const raw = "2026-11-25T23:45:30.068447";

    expect(formatAlerteDate({ dateCreation: raw })).toBe(new Date(raw).toLocaleString("fr-FR"));
  });

  it("accepte l'ancien alias dateAlerte et ne renvoie jamais Invalid Date", () => {
    const raw = "2026-11-25T23:21:46.737052";

    expect(formatAlerteDate({ dateCreation: "", dateAlerte: raw })).toBe(
      new Date(raw).toLocaleString("fr-FR"),
    );
    expect(formatAlerteDate({ dateCreation: "", dateAlerte: "pas-une-date" })).toBe("—");
  });
});

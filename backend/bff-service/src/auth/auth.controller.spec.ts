import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { HealthController } from "../health.controller";
import { ProxyController } from "../proxy/proxy.controller";
import { SESSION_COOKIE_NAME } from "../config";
import { AuthController } from "./auth.controller";
import { AuthService } from "./auth.service";
import { SessionStore } from "./session-store";

const ISSUER = "http://keycloak.test/realms/SkinBeautyRealm";
const NOW = 1_800_000_000_000;

describe("BFF /auth — cookie opaque et restauration de session", () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let fetchMock: jest.SpyInstance;
  let originalEnv: NodeJS.ProcessEnv;

  const cookieOf = (response: request.Response): string => {
    const raw = response.headers["set-cookie"];
    return Array.isArray(raw) ? raw[0] : String(raw);
  };
  const cookiePair = (cookie: string): string => cookie.split(";")[0];
  const createSession = async (
    overrides: Partial<{ accessToken: string; refreshToken: string | null; expiresAt: number }> = {},
  ): Promise<string> => {
    const response = await http.post("/auth/session").send({
      accessToken: "access-reel",
      refreshToken: "refresh-reel",
      expiresAt: NOW + 60_000,
      ...overrides,
    });
    expect(response.status).toBe(204);
    return cookiePair(cookieOf(response));
  };

  beforeAll(async () => {
    originalEnv = { ...process.env };
    process.env.KEYCLOAK_ISSUER = ISSUER;
    process.env.GATEWAY_URL = "http://gateway.test:9999";

    const moduleRef = await Test.createTestingModule({
      controllers: [AuthController, ProxyController, HealthController],
      providers: [AuthService, SessionStore],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    http = request(app.getHttpServer());
  });

  afterAll(async () => {
    await app.close();
    process.env = originalEnv;
  });

  beforeEach(() => {
    jest.spyOn(Date, "now").mockReturnValue(NOW);
    fetchMock = jest
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("", { status: 200 }));
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("pose un cookie HttpOnly/SameSite=Strict/Path=/ Max-Age=3600, sans Secure hors production", async () => {
    const response = await http.post("/auth/session").send({
      accessToken: "access-reel",
      refreshToken: "refresh-reel",
      expiresAt: NOW + 60_000,
    });

    expect(response.status).toBe(204);
    const cookie = cookieOf(response);
    expect(cookie).toContain(`${SESSION_COOKIE_NAME}=`);
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Strict");
    expect(cookie).toContain("Path=/");
    expect(cookie).toContain("Max-Age=3600");
    expect(cookie).not.toContain("Secure");
    expect(response.text).toBe("");
    // Le sessionId est opaque : aucun token ne doit apparaître dans le cookie.
    expect(cookie).not.toContain("access-reel");
    expect(cookie).not.toContain("refresh-reel");
  });

  it("ajoute Secure uniquement en production", async () => {
    const previousNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      const response = await http.post("/auth/session").send({
        accessToken: "access-reel",
        refreshToken: "refresh-reel",
        expiresAt: NOW + 60_000,
      });
      expect(cookieOf(response)).toContain("Secure");
    } finally {
      if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = previousNodeEnv;
    }
  });

  it("refuse une session sans token réel (400, aucun cookie)", async () => {
    const response = await http.post("/auth/session").send({ expiresAt: NOW + 60_000 });
    expect(response.status).toBe(400);
    expect(response.headers["set-cookie"]).toBeUndefined();
  });

  it("restaure la session après F5 à partir du cookie seul, sans refresh inutile", async () => {
    const cookie = await createSession();

    const response = await http.get("/auth/session").set("Cookie", cookie).expect(200);

    expect(response.body).toEqual({
      authenticated: true,
      accessToken: "access-reel",
      expiresAt: NOW + 60_000,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("tente un refresh silencieux réussi quand le JWT d'accès est expiré", async () => {
    const cookie = await createSession({
      accessToken: "access-expires",
      expiresAt: NOW - 1,
    });
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          access_token: "access-renouvele",
          refresh_token: "refresh-rotation",
          expires_in: 3600,
          token_type: "Bearer",
        }),
        { status: 200 },
      ),
    );

    const response = await http.get("/auth/session").set("Cookie", cookie).expect(200);

    expect(response.body).toEqual({
      authenticated: true,
      accessToken: "access-renouvele",
      expiresAt: NOW + 3_600_000,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${ISSUER}/protocol/openid-connect/token`);
    const body = new URLSearchParams(init.body as string);
    expect(body.get("grant_type")).toBe("refresh_token");
    expect(body.get("client_id")).toBe("skinbeauty-frontend");
    expect(body.get("refresh_token")).toBe("refresh-reel");
    expect(body.get("client_secret")).toBeNull();

    // La session mise à jour est réutilisée : pas de second refresh.
    const second = await http.get("/auth/session").set("Cookie", cookie).expect(200);
    expect(second.body.accessToken).toBe("access-renouvele");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("renvoie authenticated:false sans token fabriqué si le refresh échoue", async () => {
    const cookie = await createSession({ expiresAt: NOW - 1 });
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 }),
    );

    const response = await http.get("/auth/session").set("Cookie", cookie).expect(200);

    expect(response.body).toEqual({ authenticated: false });
    expect(response.body).not.toHaveProperty("accessToken");
    expect(cookieOf(response)).toContain("Max-Age=0");

    // La session est détruite côté serveur : aucun nouveau refresh n'est tenté.
    const retry = await http.get("/auth/session").set("Cookie", cookie).expect(200);
    expect(retry.body).toEqual({ authenticated: false });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("déconnecte : révocation Keycloak, session supprimée et cookie expiré", async () => {
    const cookie = await createSession();

    const response = await http.post("/auth/logout").set("Cookie", cookie).expect(204);

    expect(cookieOf(response)).toContain("Max-Age=0");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${ISSUER}/protocol/openid-connect/logout`);
    const body = new URLSearchParams(init.body as string);
    expect(body.get("refresh_token")).toBe("refresh-reel");
    expect(body.get("client_id")).toBe("skinbeauty-frontend");

    const after = await http.get("/auth/session").set("Cookie", cookie).expect(200);
    expect(after.body).toEqual({ authenticated: false });
  });

  it("/health répond UP sans authentification", async () => {
    const response = await http.get("/health").expect(200);
    expect(response.body).toEqual({ status: "UP" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

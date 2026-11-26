import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { AuthController } from "../auth/auth.controller";
import { AuthService } from "../auth/auth.service";
import { SessionStore } from "../auth/session-store";
import { SESSION_COOKIE_NAME } from "../config";
import { ProxyController } from "./proxy.controller";

const NOW = 1_800_000_000_000;

describe("BFF /api — proxy Gateway", () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let fetchMock: jest.SpyInstance;
  let originalEnv: NodeJS.ProcessEnv;

  beforeAll(async () => {
    originalEnv = { ...process.env };
    process.env.GATEWAY_URL = "http://gateway.test:9999";
    const moduleRef = await Test.createTestingModule({
      controllers: [AuthController, ProxyController],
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

  it("renvoie 401 sans session valide et n'appelle jamais la Gateway", async () => {
    const response = await http.get("/api/v1/me/profile");

    expect(response.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(response.body).not.toHaveProperty("accessToken");
  });

  it("injecte le Bearer de la session et relaie la réponse de la Gateway", async () => {
    const created = await http.post("/auth/session").send({
      accessToken: "access-reel",
      refreshToken: "refresh-reel",
      expiresAt: NOW + 60_000,
    });
    const setCookie = created.headers["set-cookie"];
    const cookie = String(Array.isArray(setCookie) ? setCookie[0] : setCookie).split(";")[0];
    expect(cookie).toContain(`${SESSION_COOKIE_NAME}=`);

    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ id: 42 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const response = await http
      .get("/api/v1/me/profile?detail=true")
      .set("Cookie", cookie)
      .expect(200);

    expect(response.body).toEqual({ id: 42 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("http://gateway.test:9999/api/v1/me/profile?detail=true");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer access-reel");
    expect(init.method).toBe("GET");
  });
});

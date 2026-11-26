"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const testing_1 = require("@nestjs/testing");
const supertest_1 = __importDefault(require("supertest"));
const health_controller_1 = require("../health.controller");
const proxy_controller_1 = require("../proxy/proxy.controller");
const config_1 = require("../config");
const auth_controller_1 = require("./auth.controller");
const auth_service_1 = require("./auth.service");
const session_store_1 = require("./session-store");
const ISSUER = "http://keycloak.test/realms/SkinBeautyRealm";
const NOW = 1_800_000_000_000;
describe("BFF /auth — cookie opaque et restauration de session", () => {
    let app;
    let http;
    let fetchMock;
    let originalEnv;
    const cookieOf = (response) => {
        const raw = response.headers["set-cookie"];
        return Array.isArray(raw) ? raw[0] : String(raw);
    };
    const cookiePair = (cookie) => cookie.split(";")[0];
    const createSession = async (overrides = {}) => {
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
        const moduleRef = await testing_1.Test.createTestingModule({
            controllers: [auth_controller_1.AuthController, proxy_controller_1.ProxyController, health_controller_1.HealthController],
            providers: [auth_service_1.AuthService, session_store_1.SessionStore],
        }).compile();
        app = moduleRef.createNestApplication();
        await app.init();
        http = (0, supertest_1.default)(app.getHttpServer());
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
        expect(cookie).toContain(`${config_1.SESSION_COOKIE_NAME}=`);
        expect(cookie).toContain("HttpOnly");
        expect(cookie).toContain("SameSite=Strict");
        expect(cookie).toContain("Path=/");
        expect(cookie).toContain("Max-Age=3600");
        expect(cookie).not.toContain("Secure");
        expect(response.text).toBe("");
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
        }
        finally {
            if (previousNodeEnv === undefined)
                delete process.env.NODE_ENV;
            else
                process.env.NODE_ENV = previousNodeEnv;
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
        fetchMock.mockResolvedValue(new Response(JSON.stringify({
            access_token: "access-renouvele",
            refresh_token: "refresh-rotation",
            expires_in: 3600,
            token_type: "Bearer",
        }), { status: 200 }));
        const response = await http.get("/auth/session").set("Cookie", cookie).expect(200);
        expect(response.body).toEqual({
            authenticated: true,
            accessToken: "access-renouvele",
            expiresAt: NOW + 3_600_000,
        });
        expect(fetchMock).toHaveBeenCalledTimes(1);
        const [url, init] = fetchMock.mock.calls[0];
        expect(url).toBe(`${ISSUER}/protocol/openid-connect/token`);
        const body = new URLSearchParams(init.body);
        expect(body.get("grant_type")).toBe("refresh_token");
        expect(body.get("client_id")).toBe("skinbeauty-frontend");
        expect(body.get("refresh_token")).toBe("refresh-reel");
        expect(body.get("client_secret")).toBeNull();
        const second = await http.get("/auth/session").set("Cookie", cookie).expect(200);
        expect(second.body.accessToken).toBe("access-renouvele");
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });
    it("renvoie authenticated:false sans token fabriqué si le refresh échoue", async () => {
        const cookie = await createSession({ expiresAt: NOW - 1 });
        fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 }));
        const response = await http.get("/auth/session").set("Cookie", cookie).expect(200);
        expect(response.body).toEqual({ authenticated: false });
        expect(response.body).not.toHaveProperty("accessToken");
        expect(cookieOf(response)).toContain("Max-Age=0");
        const retry = await http.get("/auth/session").set("Cookie", cookie).expect(200);
        expect(retry.body).toEqual({ authenticated: false });
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });
    it("déconnecte : révocation Keycloak, session supprimée et cookie expiré", async () => {
        const cookie = await createSession();
        const response = await http.post("/auth/logout").set("Cookie", cookie).expect(204);
        expect(cookieOf(response)).toContain("Max-Age=0");
        expect(fetchMock).toHaveBeenCalledTimes(1);
        const [url, init] = fetchMock.mock.calls[0];
        expect(url).toBe(`${ISSUER}/protocol/openid-connect/logout`);
        const body = new URLSearchParams(init.body);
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
//# sourceMappingURL=auth.controller.spec.js.map
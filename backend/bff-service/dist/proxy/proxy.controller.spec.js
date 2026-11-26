"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const testing_1 = require("@nestjs/testing");
const supertest_1 = __importDefault(require("supertest"));
const auth_controller_1 = require("../auth/auth.controller");
const auth_service_1 = require("../auth/auth.service");
const session_store_1 = require("../auth/session-store");
const config_1 = require("../config");
const proxy_controller_1 = require("./proxy.controller");
const NOW = 1_800_000_000_000;
describe("BFF /api — proxy Gateway", () => {
    let app;
    let http;
    let fetchMock;
    let originalEnv;
    beforeAll(async () => {
        originalEnv = { ...process.env };
        process.env.GATEWAY_URL = "http://gateway.test:9999";
        const moduleRef = await testing_1.Test.createTestingModule({
            controllers: [auth_controller_1.AuthController, proxy_controller_1.ProxyController],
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
        expect(cookie).toContain(`${config_1.SESSION_COOKIE_NAME}=`);
        fetchMock.mockResolvedValue(new Response(JSON.stringify({ id: 42 }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
        }));
        const response = await http
            .get("/api/v1/me/profile?detail=true")
            .set("Cookie", cookie)
            .expect(200);
        expect(response.body).toEqual({ id: 42 });
        expect(fetchMock).toHaveBeenCalledTimes(1);
        const [url, init] = fetchMock.mock.calls[0];
        expect(url).toBe("http://gateway.test:9999/api/v1/me/profile?detail=true");
        expect(init.headers.Authorization).toBe("Bearer access-reel");
        expect(init.method).toBe("GET");
    });
});
//# sourceMappingURL=proxy.controller.spec.js.map
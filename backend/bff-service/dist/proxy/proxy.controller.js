"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ProxyController = void 0;
const common_1 = require("@nestjs/common");
const auth_service_1 = require("../auth/auth.service");
const cookie_util_1 = require("../auth/cookie.util");
const config_1 = require("../config");
let ProxyController = class ProxyController {
    auth;
    constructor(auth) {
        this.auth = auth;
    }
    async proxy(req, res) {
        const sessionId = (0, cookie_util_1.readSessionCookie)(req);
        const session = await this.auth.resolveSession(sessionId);
        if (!session) {
            this.auth.deleteSession(sessionId);
            res.setHeader("Set-Cookie", (0, cookie_util_1.expiredCookie)());
            res.status(common_1.HttpStatus.UNAUTHORIZED).json({
                statusCode: common_1.HttpStatus.UNAUTHORIZED,
                message: "Session BFF absente ou expirée",
            });
            return;
        }
        const target = `${(0, config_1.getGatewayUrl)()}${req.originalUrl || req.url}`;
        try {
            const upstream = await fetch(target, {
                method: "GET",
                headers: { Authorization: `Bearer ${session.accessToken}` },
            });
            const body = await upstream.text();
            res.status(upstream.status);
            const contentType = upstream.headers.get("content-type");
            if (contentType)
                res.setHeader("Content-Type", contentType);
            if (upstream.status === 204) {
                res.end();
            }
            else {
                res.send(body);
            }
        }
        catch {
            res.status(common_1.HttpStatus.BAD_GATEWAY).json({
                statusCode: common_1.HttpStatus.BAD_GATEWAY,
                message: "Gateway indisponible",
            });
        }
    }
};
exports.ProxyController = ProxyController;
__decorate([
    (0, common_1.Get)("api/*path"),
    __param(0, (0, common_1.Req)()),
    __param(1, (0, common_1.Res)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], ProxyController.prototype, "proxy", null);
exports.ProxyController = ProxyController = __decorate([
    (0, common_1.Controller)(),
    __metadata("design:paramtypes", [auth_service_1.AuthService])
], ProxyController);
//# sourceMappingURL=proxy.controller.js.map
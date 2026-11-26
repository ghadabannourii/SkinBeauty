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
exports.AuthController = void 0;
const common_1 = require("@nestjs/common");
const auth_service_1 = require("./auth.service");
const create_session_dto_1 = require("./create-session.dto");
const cookie_util_1 = require("./cookie.util");
let AuthController = class AuthController {
    auth;
    constructor(auth) {
        this.auth = auth;
    }
    createSession(body, res) {
        const dto = (0, create_session_dto_1.parseCreateSession)(body);
        const session = this.auth.createSession(dto.accessToken, dto.refreshToken, dto.expiresAt);
        res.setHeader("Set-Cookie", (0, cookie_util_1.sessionCookie)(session.sessionId));
    }
    async getSession(req, res) {
        const sessionId = (0, cookie_util_1.readSessionCookie)(req);
        const session = await this.auth.resolveSession(sessionId);
        if (!session) {
            this.auth.deleteSession(sessionId);
            res.setHeader("Set-Cookie", (0, cookie_util_1.expiredCookie)());
            return { authenticated: false };
        }
        return {
            authenticated: true,
            accessToken: session.accessToken,
            expiresAt: session.expiresAt,
        };
    }
    async logout(req, res) {
        const sessionId = (0, cookie_util_1.readSessionCookie)(req);
        await this.auth.revoke(this.auth.peekSession(sessionId));
        this.auth.deleteSession(sessionId);
        res.setHeader("Set-Cookie", (0, cookie_util_1.expiredCookie)());
    }
};
exports.AuthController = AuthController;
__decorate([
    (0, common_1.Post)("session"),
    (0, common_1.HttpCode)(common_1.HttpStatus.NO_CONTENT),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", void 0)
], AuthController.prototype, "createSession", null);
__decorate([
    (0, common_1.Get)("session"),
    __param(0, (0, common_1.Req)()),
    __param(1, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "getSession", null);
__decorate([
    (0, common_1.Post)("logout"),
    (0, common_1.HttpCode)(common_1.HttpStatus.NO_CONTENT),
    __param(0, (0, common_1.Req)()),
    __param(1, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "logout", null);
exports.AuthController = AuthController = __decorate([
    (0, common_1.Controller)("auth"),
    __metadata("design:paramtypes", [auth_service_1.AuthService])
], AuthController);
//# sourceMappingURL=auth.controller.js.map
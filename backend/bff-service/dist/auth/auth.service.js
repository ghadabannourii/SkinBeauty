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
Object.defineProperty(exports, "__esModule", { value: true });
exports.AuthService = void 0;
const common_1 = require("@nestjs/common");
const config_1 = require("../config");
const session_store_1 = require("./session-store");
let AuthService = class AuthService {
    sessions;
    constructor(sessions) {
        this.sessions = sessions;
    }
    createSession(accessToken, refreshToken, expiresAt) {
        return this.sessions.create(accessToken, refreshToken, expiresAt);
    }
    peekSession(sessionId) {
        return this.sessions.get(sessionId);
    }
    deleteSession(sessionId) {
        this.sessions.delete(sessionId);
    }
    async resolveSession(sessionId) {
        const session = this.sessions.get(sessionId);
        if (!session)
            return null;
        if (Date.now() < session.expiresAt)
            return session;
        if (!session.refreshToken) {
            this.sessions.delete(session.sessionId);
            return null;
        }
        const refreshed = await this.tryRefresh(session.refreshToken);
        if (!refreshed) {
            this.sessions.delete(session.sessionId);
            return null;
        }
        return this.sessions.update(session.sessionId, refreshed);
    }
    async revoke(session) {
        if (!session?.refreshToken)
            return;
        const body = new URLSearchParams({
            client_id: (0, config_1.getClientId)(),
            refresh_token: session.refreshToken,
        });
        try {
            await fetch((0, config_1.logoutEndpoint)(), {
                method: "POST",
                headers: { "Content-Type": "application/x-www-form-urlencoded" },
                body: body.toString(),
            });
        }
        catch {
        }
    }
    async tryRefresh(refreshToken) {
        const body = new URLSearchParams({
            grant_type: "refresh_token",
            client_id: (0, config_1.getClientId)(),
            refresh_token: refreshToken,
        });
        try {
            const response = await fetch((0, config_1.tokenEndpoint)(), {
                method: "POST",
                headers: { "Content-Type": "application/x-www-form-urlencoded" },
                body: body.toString(),
            });
            if (!response.ok)
                return null;
            const payload = (await response.json());
            if (typeof payload.access_token !== "string" || payload.access_token.trim() === "") {
                return null;
            }
            const lifetime = typeof payload.expires_in === "number" &&
                Number.isFinite(payload.expires_in) &&
                payload.expires_in > 0
                ? payload.expires_in
                : 0;
            const rotated = typeof payload.refresh_token === "string" && payload.refresh_token.trim() !== ""
                ? payload.refresh_token
                : undefined;
            return {
                accessToken: payload.access_token,
                expiresAt: Date.now() + lifetime * 1000,
                ...(rotated ? { refreshToken: rotated } : {}),
            };
        }
        catch {
            return null;
        }
    }
};
exports.AuthService = AuthService;
exports.AuthService = AuthService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [session_store_1.SessionStore])
], AuthService);
//# sourceMappingURL=auth.service.js.map
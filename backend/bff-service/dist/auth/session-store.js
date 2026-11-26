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
exports.SessionStore = void 0;
const common_1 = require("@nestjs/common");
const node_crypto_1 = require("node:crypto");
const config_1 = require("../config");
let SessionStore = class SessionStore {
    sessions = new Map();
    purgeTimer;
    constructor() {
        this.purgeTimer = setInterval(() => this.purge(), 60_000);
        this.purgeTimer.unref?.();
    }
    onModuleDestroy() {
        clearInterval(this.purgeTimer);
    }
    create(accessToken, refreshToken, expiresAt, now = Date.now()) {
        this.purge(now);
        const session = {
            sessionId: (0, node_crypto_1.randomUUID)(),
            accessToken,
            refreshToken,
            expiresAt,
            sessionDeadline: now + config_1.SESSION_TTL_SECONDS * 1000,
        };
        this.sessions.set(session.sessionId, session);
        return session;
    }
    get(sessionId, now = Date.now()) {
        if (!sessionId)
            return null;
        const session = this.sessions.get(sessionId);
        if (!session)
            return null;
        if (now >= session.sessionDeadline) {
            this.sessions.delete(sessionId);
            return null;
        }
        return session;
    }
    update(sessionId, patch) {
        const session = this.sessions.get(sessionId);
        if (!session)
            return null;
        const updated = { ...session, ...patch };
        this.sessions.set(sessionId, updated);
        return updated;
    }
    delete(sessionId) {
        if (sessionId)
            this.sessions.delete(sessionId);
    }
    purge(now = Date.now()) {
        for (const [id, session] of this.sessions) {
            if (now >= session.sessionDeadline)
                this.sessions.delete(id);
        }
    }
};
exports.SessionStore = SessionStore;
exports.SessionStore = SessionStore = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [])
], SessionStore);
//# sourceMappingURL=session-store.js.map
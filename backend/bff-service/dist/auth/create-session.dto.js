"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.parseCreateSession = parseCreateSession;
const common_1 = require("@nestjs/common");
function parseCreateSession(body) {
    if (!body || typeof body !== "object") {
        throw new common_1.BadRequestException("Corps de session invalide");
    }
    const candidate = body;
    if (typeof candidate.accessToken !== "string" || candidate.accessToken.trim() === "") {
        throw new common_1.BadRequestException("accessToken requis");
    }
    if (typeof candidate.expiresAt !== "number" ||
        !Number.isFinite(candidate.expiresAt) ||
        candidate.expiresAt <= 0) {
        throw new common_1.BadRequestException("expiresAt invalide");
    }
    const refreshToken = typeof candidate.refreshToken === "string" && candidate.refreshToken.trim() !== ""
        ? candidate.refreshToken
        : null;
    return {
        accessToken: candidate.accessToken,
        refreshToken,
        expiresAt: candidate.expiresAt,
    };
}
//# sourceMappingURL=create-session.dto.js.map
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.readSessionCookie = readSessionCookie;
exports.sessionCookie = sessionCookie;
exports.expiredCookie = expiredCookie;
const config_1 = require("../config");
function readSessionCookie(req) {
    const header = req.headers.cookie;
    if (!header)
        return null;
    for (const part of header.split(";")) {
        const separator = part.indexOf("=");
        if (separator < 0)
            continue;
        if (part.slice(0, separator).trim() !== config_1.SESSION_COOKIE_NAME)
            continue;
        try {
            return decodeURIComponent(part.slice(separator + 1).trim()) || null;
        }
        catch {
            return null;
        }
    }
    return null;
}
function flags() {
    return `HttpOnly; SameSite=Strict; Path=/${(0, config_1.isProduction)() ? "; Secure" : ""}`;
}
function sessionCookie(sessionId) {
    return `${config_1.SESSION_COOKIE_NAME}=${encodeURIComponent(sessionId)}; ${flags()}; Max-Age=${config_1.SESSION_TTL_SECONDS}`;
}
function expiredCookie() {
    return `${config_1.SESSION_COOKIE_NAME}=; ${flags()}; Max-Age=0`;
}
//# sourceMappingURL=cookie.util.js.map
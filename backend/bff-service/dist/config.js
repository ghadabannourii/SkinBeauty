"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DEFAULT_GATEWAY_URL = exports.DEFAULT_ISSUER = exports.DEFAULT_CLIENT_ID = exports.SESSION_TTL_SECONDS = exports.SESSION_COOKIE_NAME = void 0;
exports.getIssuer = getIssuer;
exports.getClientId = getClientId;
exports.getGatewayUrl = getGatewayUrl;
exports.isProduction = isProduction;
exports.tokenEndpoint = tokenEndpoint;
exports.logoutEndpoint = logoutEndpoint;
exports.SESSION_COOKIE_NAME = "skinbeauty_bff_session";
exports.SESSION_TTL_SECONDS = 3600;
exports.DEFAULT_CLIENT_ID = "skinbeauty-frontend";
exports.DEFAULT_ISSUER = "http://localhost:8099/realms/SkinBeautyRealm";
exports.DEFAULT_GATEWAY_URL = "http://gateway:9999";
function getIssuer() {
    return (process.env.KEYCLOAK_ISSUER || process.env.Keycloak__Issuer || exports.DEFAULT_ISSUER).replace(/\/+$/, "");
}
function getClientId() {
    return process.env.KEYCLOAK_CLIENT_ID || exports.DEFAULT_CLIENT_ID;
}
function getGatewayUrl() {
    return (process.env.Gateway__Url || process.env.GATEWAY_URL || exports.DEFAULT_GATEWAY_URL).replace(/\/+$/, "");
}
function isProduction() {
    return process.env.NODE_ENV === "production";
}
function tokenEndpoint() {
    return `${getIssuer()}/protocol/openid-connect/token`;
}
function logoutEndpoint() {
    return `${getIssuer()}/protocol/openid-connect/logout`;
}
//# sourceMappingURL=config.js.map
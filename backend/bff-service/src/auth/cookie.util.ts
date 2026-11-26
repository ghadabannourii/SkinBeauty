import type { Request } from "express";
import { isProduction, SESSION_COOKIE_NAME, SESSION_TTL_SECONDS } from "../config";

/** Lit le cookie opaque. Les tokens ne sont jamais exposés au navigateur. */
export function readSessionCookie(req: Request): string | null {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0) continue;
    if (part.slice(0, separator).trim() !== SESSION_COOKIE_NAME) continue;
    try {
      return decodeURIComponent(part.slice(separator + 1).trim()) || null;
    } catch {
      return null;
    }
  }
  return null;
}

function flags(): string {
  // `Secure` uniquement en production : le HTTP local doit rester utilisable.
  return `HttpOnly; SameSite=Strict; Path=/${isProduction() ? "; Secure" : ""}`;
}

export function sessionCookie(sessionId: string): string {
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(sessionId)}; ${flags()}; Max-Age=${SESSION_TTL_SECONDS}`;
}

export function expiredCookie(): string {
  return `${SESSION_COOKIE_NAME}=; ${flags()}; Max-Age=0`;
}

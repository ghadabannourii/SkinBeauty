import { Controller, Get, HttpStatus, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { AuthService } from "../auth/auth.service";
import { expiredCookie, readSessionCookie } from "../auth/cookie.util";
import { getGatewayUrl } from "../config";

/**
 * Proxy minimal vers la Gateway (:9999 par défaut). Le JWT n'est jamais lu
 * depuis le navigateur : il est injecté depuis la session liée au cookie.
 * Seuls GET /api/** sont exposés ici (les appels d'écriture restent directs
 * tant que le flag VITE_BFF_URL n'est pas généralisé).
 */
@Controller()
export class ProxyController {
  constructor(private readonly auth: AuthService) {}

  @Get("api/*path")
  async proxy(@Req() req: Request, @Res() res: Response): Promise<void> {
    const sessionId = readSessionCookie(req);
    const session = await this.auth.resolveSession(sessionId);
    if (!session) {
      this.auth.deleteSession(sessionId);
      res.setHeader("Set-Cookie", expiredCookie());
      res.status(HttpStatus.UNAUTHORIZED).json({
        statusCode: HttpStatus.UNAUTHORIZED,
        message: "Session BFF absente ou expirée",
      });
      return;
    }

    // originalUrl conserve le chemin /api/... et la query string.
    const target = `${getGatewayUrl()}${req.originalUrl || req.url}`;
    try {
      const upstream = await fetch(target, {
        method: "GET",
        headers: { Authorization: `Bearer ${session.accessToken}` },
      });
      const body = await upstream.text();
      res.status(upstream.status);
      const contentType = upstream.headers.get("content-type");
      if (contentType) res.setHeader("Content-Type", contentType);
      if (upstream.status === 204) {
        res.end();
      } else {
        res.send(body);
      }
    } catch {
      res.status(HttpStatus.BAD_GATEWAY).json({
        statusCode: HttpStatus.BAD_GATEWAY,
        message: "Gateway indisponible",
      });
    }
  }
}

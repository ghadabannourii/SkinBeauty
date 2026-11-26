import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { AuthService } from "./auth.service";
import { CreateSessionDto, parseCreateSession } from "./create-session.dto";
import { expiredCookie, readSessionCookie, sessionCookie } from "./cookie.util";

export interface SessionResponse {
  authenticated: boolean;
  accessToken?: string;
  expiresAt?: number;
}

@Controller("auth")
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  /** Appelé après le callback PKCE : échange les tokens contre un cookie opaque. */
  @Post("session")
  @HttpCode(HttpStatus.NO_CONTENT)
  createSession(
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ): void {
    const dto: CreateSessionDto = parseCreateSession(body);
    const session = this.auth.createSession(dto.accessToken, dto.refreshToken, dto.expiresAt);
    res.setHeader("Set-Cookie", sessionCookie(session.sessionId));
    // 204 sans corps. Les tokens ne sont ni journalisés ni renvoyés au navigateur.
  }

  /** Restauration après F5 : le cookie suffit, avec refresh silencieux si besoin. */
  @Get("session")
  async getSession(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SessionResponse> {
    const sessionId = readSessionCookie(req);
    const session = await this.auth.resolveSession(sessionId);
    if (!session) {
      this.auth.deleteSession(sessionId);
      res.setHeader("Set-Cookie", expiredCookie());
      return { authenticated: false };
    }
    return {
      authenticated: true,
      accessToken: session.accessToken,
      expiresAt: session.expiresAt,
    };
  }

  /** Révocation Keycloak best-effort + destruction locale de la session. */
  @Post("logout")
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    const sessionId = readSessionCookie(req);
    await this.auth.revoke(this.auth.peekSession(sessionId));
    this.auth.deleteSession(sessionId);
    res.setHeader("Set-Cookie", expiredCookie());
  }
}

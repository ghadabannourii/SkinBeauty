import { Injectable } from "@nestjs/common";
import { getClientId, logoutEndpoint, tokenEndpoint } from "../config";
import { BffSession, SessionStore } from "./session-store";

interface RefreshResult {
  accessToken: string;
  expiresAt: number;
  refreshToken?: string;
}

@Injectable()
export class AuthService {
  constructor(private readonly sessions: SessionStore) {}

  createSession(
    accessToken: string,
    refreshToken: string | null,
    expiresAt: number,
  ): BffSession {
    return this.sessions.create(accessToken, refreshToken, expiresAt);
  }

  /** Session brute, sans tentative de refresh (utilisée au logout). */
  peekSession(sessionId: string | null | undefined): BffSession | null {
    return this.sessions.get(sessionId);
  }

  deleteSession(sessionId: string | null | undefined): void {
    this.sessions.delete(sessionId);
  }

  /**
   * Résout le cookie en session valide. Si le JWT d'accès est expiré, tente un
   * refresh silencieux auprès de Keycloak. Échec => session détruite, sans
   * jamais renvoyer de token inventé ni conserver un JWT périmé.
   */
  async resolveSession(sessionId: string | null | undefined): Promise<BffSession | null> {
    const session = this.sessions.get(sessionId);
    if (!session) return null;
    if (Date.now() < session.expiresAt) return session;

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

  /**
   * Révocation best-effort : Keycloak peut être momentanément indisponible,
   * la déconnexion locale doit toujours supprimer la session et le cookie.
   */
  async revoke(session: BffSession | null): Promise<void> {
    if (!session?.refreshToken) return;
    const body = new URLSearchParams({
      client_id: getClientId(),
      refresh_token: session.refreshToken,
    });
    try {
      await fetch(logoutEndpoint(), {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString(),
      });
    } catch {
      // Déconnexion locale quand même : on ne journalise ni token ni erreur de token.
    }
  }

  private async tryRefresh(refreshToken: string): Promise<RefreshResult | null> {
    const body = new URLSearchParams({
      grant_type: "refresh_token",
      client_id: getClientId(),
      refresh_token: refreshToken,
      // Aucun client_secret : le client est public (PKCE).
    });
    try {
      const response = await fetch(tokenEndpoint(), {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString(),
      });
      if (!response.ok) return null;

      const payload = (await response.json()) as {
        access_token?: unknown;
        expires_in?: unknown;
        refresh_token?: unknown;
      };
      // Un token réellement renvoyé par Keycloak est exigé ; sinon échec franc.
      if (typeof payload.access_token !== "string" || payload.access_token.trim() === "") {
        return null;
      }
      const lifetime =
        typeof payload.expires_in === "number" &&
        Number.isFinite(payload.expires_in) &&
        payload.expires_in > 0
          ? payload.expires_in
          : 0;
      const rotated =
        typeof payload.refresh_token === "string" && payload.refresh_token.trim() !== ""
          ? payload.refresh_token
          : undefined;

      return {
        accessToken: payload.access_token,
        expiresAt: Date.now() + lifetime * 1000,
        ...(rotated ? { refreshToken: rotated } : {}),
      };
    } catch {
      return null;
    }
  }
}

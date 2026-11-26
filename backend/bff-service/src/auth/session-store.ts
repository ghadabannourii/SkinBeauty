import { Injectable, OnModuleDestroy } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { SESSION_TTL_SECONDS } from "../config";

export interface BffSession {
  /** Identifiant opaque : seule cette valeur transite dans le cookie. */
  sessionId: string;
  accessToken: string;
  /** Peut être absent : dans ce cas aucun refresh silencieux n'est tenté. */
  refreshToken: string | null;
  /** Expiration du JWT d'accès, en millisecondes epoch. */
  expiresAt: number;
  /** Expiration de la session BFF elle-même, en millisecondes epoch. */
  sessionDeadline: number;
}

/**
 * Store de sessions EN MÉMOIRE uniquement.
 *
 * ATTENTION : ce store n'est PAS distribué. Il est volontairement minimal pour
 * un déploiement mono-instance (BFF-lite). AVANT toute mise à l'échelle en
 * plusieurs instances / conteneurs, IL DOIT ÊTRE REMPLACÉ PAR REDIS (ou un
 * store partagé équivalent), sinon un cookie émis par une instance ne sera pas
 * reconnu par une autre. Les tokens ne sont jamais journalisés.
 */
@Injectable()
export class SessionStore implements OnModuleDestroy {
  private readonly sessions = new Map<string, BffSession>();
  private readonly purgeTimer: NodeJS.Timeout;

  constructor() {
    // Purge périodique des sessions expirées (en plus du nettoyage à la lecture).
    this.purgeTimer = setInterval(() => this.purge(), 60_000);
    this.purgeTimer.unref?.();
  }

  onModuleDestroy(): void {
    clearInterval(this.purgeTimer);
  }

  create(
    accessToken: string,
    refreshToken: string | null,
    expiresAt: number,
    now: number = Date.now(),
  ): BffSession {
    this.purge(now);
    const session: BffSession = {
      sessionId: randomUUID(),
      accessToken,
      refreshToken,
      expiresAt,
      sessionDeadline: now + SESSION_TTL_SECONDS * 1000,
    };
    this.sessions.set(session.sessionId, session);
    return session;
  }

  get(sessionId: string | null | undefined, now: number = Date.now()): BffSession | null {
    if (!sessionId) return null;
    const session = this.sessions.get(sessionId);
    if (!session) return null;
    if (now >= session.sessionDeadline) {
      this.sessions.delete(sessionId);
      return null;
    }
    return session;
  }

  update(
    sessionId: string,
    patch: Partial<Pick<BffSession, "accessToken" | "refreshToken" | "expiresAt">>,
  ): BffSession | null {
    const session = this.sessions.get(sessionId);
    if (!session) return null;
    const updated: BffSession = { ...session, ...patch };
    this.sessions.set(sessionId, updated);
    return updated;
  }

  delete(sessionId: string | null | undefined): void {
    if (sessionId) this.sessions.delete(sessionId);
  }

  private purge(now: number = Date.now()): void {
    for (const [id, session] of this.sessions) {
      if (now >= session.sessionDeadline) this.sessions.delete(id);
    }
  }
}

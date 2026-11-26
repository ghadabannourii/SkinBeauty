import { BadRequestException } from "@nestjs/common";

export interface CreateSessionDto {
  accessToken: string;
  refreshToken: string | null;
  /** Expiration effective du JWT, déjà calculée côté navigateur (ms epoch). */
  expiresAt: number;
}

/** Validation stricte : aucun token n'est fabriqué, aucun secret n'est accepté. */
export function parseCreateSession(body: unknown): CreateSessionDto {
  if (!body || typeof body !== "object") {
    throw new BadRequestException("Corps de session invalide");
  }
  const candidate = body as Record<string, unknown>;
  if (typeof candidate.accessToken !== "string" || candidate.accessToken.trim() === "") {
    throw new BadRequestException("accessToken requis");
  }
  if (
    typeof candidate.expiresAt !== "number" ||
    !Number.isFinite(candidate.expiresAt) ||
    candidate.expiresAt <= 0
  ) {
    throw new BadRequestException("expiresAt invalide");
  }
  const refreshToken =
    typeof candidate.refreshToken === "string" && candidate.refreshToken.trim() !== ""
      ? candidate.refreshToken
      : null;

  return {
    accessToken: candidate.accessToken,
    refreshToken,
    expiresAt: candidate.expiresAt,
  };
}

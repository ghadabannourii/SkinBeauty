import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CurrentUser } from './current-user.interface';

/**
 * Résolution d'identité centralisée.
 *
 * routine-ms ne connaît que l'ID numérique de profil-ms (stocké dans MongoDB).
 * Pour éviter de dupliquer la logique JWT et de risquer une dérive, on demande
 * à profil-ms de valider le token et de nous renvoyer le profil lié au « sub ».
 * Un token invalide est donc rejeté par profil-ms (source de vérité).
 *
 * Résultat mis en cache 60 s par empreinte du token : cela évite un aller-retour
 * par requête sans conserver le token brut en mémoire.
 */
@Injectable()
export class IdentityService {
  private readonly logger = new Logger(IdentityService.name);
  private readonly cache = new Map<string, { user: CurrentUser; expiresAt: number }>();
  private readonly cacheTtlMs = 60_000;

  constructor(private readonly configService: ConfigService) {}

  async resolve(bearerToken: string): Promise<CurrentUser> {
    const fingerprint = await this.fingerprint(bearerToken);
    const cached = this.cache.get(fingerprint);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.user;
    }
    if (cached) {
      this.cache.delete(fingerprint);
    }

    const baseUrl = this.configService.get<string>(
      'PROFIL_MS_URL',
      'http://localhost:8081',
    );
    const url = `${baseUrl.replace(/\/$/, '')}/api/v1/me/profile`;

    let response: Response;
    try {
      response = await fetch(url, {
        headers: { Authorization: `Bearer ${bearerToken}` },
        // Échec rapide : on ne veut pas bloquer la requête utilisateur
        signal: AbortSignal.timeout(5_000),
      });
    } catch (error) {
      this.logger.warn(
        `profil-ms indisponible lors de la résolution d'identité : ${(error as Error).message}`,
      );
      throw new UnauthorizedException('Identité impossible à vérifier');
    }

    if (response.status === 401 || response.status === 403) {
      throw new UnauthorizedException('Jeton invalide ou expiré');
    }
    if (response.status === 404) {
      throw new UnauthorizedException('Aucun profil lié à cette identité');
    }
    if (!response.ok) {
      throw new UnauthorizedException('Résolution d\'identité refusée');
    }

    const profile = (await response.json()) as {
      id?: number;
      keycloakSubject?: string;
      email?: string;
      admin?: boolean;
    };
    if (
      typeof profile.id !== 'number' ||
      typeof profile.keycloakSubject !== 'string' ||
      profile.keycloakSubject.length === 0
    ) {
      this.logger.error('Réponse /me/profile invalide : champs d\'identité manquants');
      throw new UnauthorizedException('Profil d\'identité incomplet');
    }

    const user: CurrentUser = {
      profileId: profile.id,
      subject: profile.keycloakSubject,
      email: profile.email ?? '',
      admin: profile.admin === true,
    };
    this.cache.set(fingerprint, { user, expiresAt: Date.now() + this.cacheTtlMs });
    return user;
  }

  /** Empreinte SHA-256 : on ne garde jamais le JWT en clé de cache. */
  private async fingerprint(token: string): Promise<string> {
    const bytes = new TextEncoder().encode(token);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
}

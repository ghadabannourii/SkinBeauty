import { Request } from 'express';

/** Identité résolue depuis profil-ms à partir du « sub » Keycloak. */
export interface CurrentUser {
  /** ID numérique profil-ms — seule clé comprise par la base MongoDB. */
  profileId: number;
  /** Claim « sub » du JWT Keycloak. */
  subject: string;
  email: string;
  /** Rôle admin validé par profil-ms — n'autorise PAS l'accès aux données d'autrui. */
  admin: boolean;
}

/** Requête enrichie par le garde d'identité. */
export interface AuthenticatedRequest extends Request {
  currentUser?: CurrentUser;
}

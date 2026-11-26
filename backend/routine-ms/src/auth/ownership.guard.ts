import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthenticatedRequest } from './current-user.interface';
import { IS_PUBLIC_KEY } from './public.decorator';

/**
 * Bloque l'accès horizontal (IDOR) : le `userId` de la route ou du corps
 * doit être celui du profil lié au « sub » authentifié.
 *
 * Le rôle admin ne contourne PAS cette règle : conformément à la mission,
 * un admin ne lit pas les données privées d'autrui sans délégation explicite.
 */
@Injectable()
export class OwnershipGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    // Les consumers RabbitMQ n'ont ni params ni.body HTTP : les gardiens
    // d'appartenance ne s'appliquent qu'aux contrôleurs HTTP.
    if (typeof context.getType === 'function' && context.getType() !== 'http') {
      return true;
    }

    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const currentUser = request.currentUser;
    if (!currentUser) {
      // CurrentUserGuard doit toujours s'exécuter avant celui-ci.
      throw new ForbiddenException('Identité non résolue');
    }

    const requestedId =
      request.params?.userId !== undefined
        ? Number(request.params.userId)
        : request.body?.userId !== undefined
          ? Number(request.body.userId)
          : undefined;

    if (requestedId === undefined || Number.isNaN(requestedId)) {
      return true; // route sans userId (ex. GET /routines) — filtrée côté service
    }

    if (requestedId !== currentUser.profileId) {
      throw new ForbiddenException(
        'Accès refusé : cette routine appartient à un autre utilisateur',
      );
    }
    return true;
  }
}

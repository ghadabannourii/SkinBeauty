import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { AuthenticatedRequest, CurrentUser } from './current-user.interface';

/** Accède à l'identité résolue par CurrentUserGuard. */
export const CurrentUserParam = createParamDecorator(
  (_data: unknown, context: ExecutionContext): CurrentUser => {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!request.currentUser) {
      throw new Error('CurrentUserGuard n\'a pas initialisé l\'identité');
    }
    return request.currentUser;
  },
);

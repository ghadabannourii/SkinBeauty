import { ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { CurrentUserGuard } from './current-user.guard';
import { OwnershipGuard } from './ownership.guard';
import { IdentityService } from './identity.service';
import { CurrentUser } from './current-user.interface';

const alice: CurrentUser = {
  profileId: 7,
  subject: 'sub-alice',
  email: 'alice@skinbeauty.tn',
  admin: false,
};

function context(params: Record<string, string> = {}, body: Record<string, unknown> = {}, authorization?: string, currentUser?: CurrentUser) {
  const request = { params, body, headers: authorization ? { authorization } : {} } as any;
  if (currentUser) request.currentUser = currentUser;
  return {
    switchToHttp: () => ({ getRequest: () => request }),
    getHandler: () => () => undefined,
    getClass: () => class {},
    _request: request,
  } as unknown as ExecutionContext & { _request: any };
}

function rabbitContext(): ExecutionContext {
  return {
    getType: () => 'rmq',
    switchToHttp: () => ({ getRequest: () => ({}) }),
    getHandler: () => () => undefined,
    getClass: () => class {},
  } as unknown as ExecutionContext;
}

describe('CurrentUserGuard', () => {
  const reflector = new Reflector();
  const identity = { resolve: jest.fn() } as unknown as IdentityService;
  const guard = new CurrentUserGuard(reflector, identity);

  beforeEach(() => jest.clearAllMocks());

  it('ignore les handlers RabbitMQ (pas de JWT dans un message)', async () => {
    expect(await guard.canActivate(rabbitContext())).toBe(true);
    expect(identity.resolve).not.toHaveBeenCalled();
  });

  it('refuse une requête sans en-tête Bearer', async () => {
    await expect(guard.canActivate(context())).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('refuse un Bearer vide', async () => {
    await expect(guard.canActivate(context({}, {}, 'Bearer '))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('attache l\'identité résolue à la requête', async () => {
    (identity.resolve as jest.Mock).mockResolvedValue(alice);
    const ctx = context({}, {}, 'Bearer jwt-valide');

    expect(await guard.canActivate(ctx)).toBe(true);
    expect((ctx as any)._request.currentUser).toEqual(alice);
  });
});

describe('OwnershipGuard — IDOR et élévation verticale', () => {
  const guard = new OwnershipGuard(new Reflector());

  it('ignore les handlers RabbitMQ (pas de userId HTTP à vérifier)', () => {
    expect(guard.canActivate(rabbitContext())).toBe(true);
  });

  it('autorise le propriétaire de la ressource', () => {
    expect(guard.canActivate(context({ userId: '7' }, {}, undefined, alice))).toBe(true);
  });

  it('bloque l\'accès horizontal vers un autre utilisateur (403)', () => {
    expect(() => guard.canActivate(context({ userId: '9' }, {}, undefined, alice))).toThrow(
      ForbiddenException,
    );
  });

  it('vérifie aussi le userId du corps (POST /routines/generate)', () => {
    expect(() => guard.canActivate(context({}, { userId: 9 }, undefined, alice))).toThrow(
      ForbiddenException,
    );
  });

  it('un admin NE contourne PAS l\'appartenance (pas d\'accès vertical)', () => {
    const admin: CurrentUser = { ...alice, admin: true };
    expect(() => guard.canActivate(context({ userId: '9' }, {}, undefined, admin))).toThrow(
      ForbiddenException,
    );
  });

  it('refuse si aucune identité n\'a été résolue', () => {
    expect(() => guard.canActivate(context({ userId: '7' }))).toThrow(ForbiddenException);
  });
});

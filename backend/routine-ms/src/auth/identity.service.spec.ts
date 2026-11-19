import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IdentityService } from './identity.service';

describe('IdentityService — résolution via profil-ms', () => {
  const originalFetch = global.fetch;
  let fetchMock: jest.Mock;
  let service: IdentityService;

  beforeEach(() => {
    fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
    service = new IdentityService({
      get: (key: string, fallback?: string) =>
        key === 'PROFIL_MS_URL' ? 'http://profil-ms:8081' : (fallback as string),
    } as unknown as ConfigService);
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  const profileResponse = (overrides: Record<string, unknown> = {}) =>
    ({
      status: 200,
      ok: true,
      json: async () => ({
        id: 7,
        keycloakSubject: 'sub-alice',
        email: 'alice@skinbeauty.tn',
        admin: false,
        ...overrides,
      }),
    }) as unknown as Response;

  it('résout le profil et transmet le Bearer à profil-ms', async () => {
    fetchMock.mockResolvedValue(profileResponse());

    const user = await service.resolve('jwt-de-test');

    expect(user).toEqual({
      profileId: 7,
      subject: 'sub-alice',
      email: 'alice@skinbeauty.tn',
      admin: false,
    });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://profil-ms:8081/api/v1/me/profile');
    expect((init.headers as Record<string, string>).Authorization).toBe(
      'Bearer jwt-de-test',
    );
  });

  it('rejette un token refusé par profil-ms (401)', async () => {
    fetchMock.mockResolvedValue({ status: 401, ok: false } as Response);

    await expect(service.resolve('jwt-invalide')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('rejette un token sans profil lié (404)', async () => {
    fetchMock.mockResolvedValue({ status: 404, ok: false } as Response);

    await expect(service.resolve('jwt-sans-profil')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('rejette une réponse sans identité exploitable', async () => {
    fetchMock.mockResolvedValue(profileResponse({ id: undefined, keycloakSubject: undefined }));

    await expect(service.resolve('jwt-partiel')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('met en cache par empreinte : deux appels ne font qu\'un appel HTTP', async () => {
    fetchMock.mockResolvedValue(profileResponse({ admin: true }));

    const first = await service.resolve('jwt-cache');
    const second = await service.resolve('jwt-cache');

    expect(first.profileId).toBe(second.profileId);
    expect(second.admin).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('ne stocke jamais le token brut comme clé de cache', async () => {
    fetchMock.mockResolvedValue(profileResponse());
    await service.resolve('jwt-secret');
    const keys = (service as unknown as { cache: Map<string, unknown> }).cache.keys();
    expect([...keys]).not.toContain('jwt-secret');
  });
});

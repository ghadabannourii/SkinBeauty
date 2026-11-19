import {
  buildInstancePayload,
  initEureka,
  readEurekaConfig,
} from './eureka.config';

/** Laisse s'écouler les micro-tâches déclenchées par `void register()`. */
const flushPromises = () => new Promise<void>((resolve) => setImmediate(resolve));

describe('Client Eureka natif (sans eureka-js-client)', () => {
  const env = {
    EUREKA_HOST: 'eureka-server',
    EUREKA_PORT: '8761',
    PORT: '3001',
    SERVICE_NAME: 'ROUTINE-MS',
    SERVICE_HOST: 'routine-ms',
    SERVICE_IP: '10.0.0.7',
  };

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('lit la configuration depuis l’environnement (SERVICE_HOST / SERVICE_IP conservés)', () => {
    expect(readEurekaConfig(env)).toEqual({
      eurekaHost: 'eureka-server',
      eurekaPort: 8761,
      servicePort: 3001,
      serviceName: 'ROUTINE-MS',
      serviceHostName: 'routine-ms',
      serviceIpAddr: '10.0.0.7',
    });
  });

  it('applique les valeurs par défaut du démarrage local', () => {
    expect(readEurekaConfig({})).toEqual({
      eurekaHost: 'localhost',
      eurekaPort: 8761,
      servicePort: 3001,
      serviceName: 'ROUTINE-MS',
      serviceHostName: 'routine-ms',
      serviceIpAddr: 'routine-ms',
    });
  });

  it('construit un payload d’enregistrement Eureka valide', () => {
    const payload = buildInstancePayload(
      readEurekaConfig(env),
      'routine-ms:3001:abc12345',
    );

    expect(payload.instance.instanceId).toBe('routine-ms:3001:abc12345');
    expect(payload.instance.app).toBe('ROUTINE-MS');
    expect(payload.instance.hostName).toBe('routine-ms');
    expect(payload.instance.ipAddr).toBe('10.0.0.7');
    expect(payload.instance.status).toBe('UP');
    expect(payload.instance.port).toEqual({ $: 3001, '@enabled': 'true' });
    expect(payload.instance.vipAddress).toBe('routine-ms');
    expect(payload.instance.healthCheckUrl).toBe('http://routine-ms:3001/health');
    expect(payload.instance.statusPageUrl).toBe('http://routine-ms:3001/api-docs');
    expect(payload.instance.dataCenterInfo.name).toBe('MyOwn');
  });

  it('enregistre le service puis envoie des heartbeats ; se réenregistre sur 404', async () => {
    let heartbeat: (() => Promise<void>) | undefined;
    const unref = jest.fn();
    jest.spyOn(global, 'setInterval').mockImplementation(((fn: () => Promise<void>) => {
      heartbeat = fn;
      return { unref } as unknown as NodeJS.Timeout;
    }) as typeof setInterval);

    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce({ status: 204 } as Response) // inscription
      .mockResolvedValueOnce({ status: 200 } as Response) // heartbeat 1
      .mockResolvedValueOnce({ status: 404 } as Response) // heartbeat 2 -> bail expiré
      .mockResolvedValue({ status: 204 } as Response); // ré-inscription

    expect(() => initEureka(env)).not.toThrow();
    await flushPromises();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(
      'http://eureka-server:8761/eureka/apps/ROUTINE-MS',
    );
    expect(fetchMock.mock.calls[0][1]?.method).toBe('POST');
    const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(body.instance.instanceId).toMatch(/^routine-ms:3001:[0-9a-f]{8}$/);
    expect(unref).toHaveBeenCalledTimes(1);

    expect(heartbeat).toBeDefined();
    await heartbeat!();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][0]).toContain('/eureka/apps/ROUTINE-MS/routine-ms:3001:');
    expect(fetchMock.mock.calls[1][1]?.method).toBe('PUT');

    await heartbeat!();
    expect(fetchMock).toHaveBeenCalledTimes(4); // POST, PUT, PUT(404), POST
    expect(fetchMock.mock.calls[2][1]?.method).toBe('PUT');
    expect(fetchMock.mock.calls[3][1]?.method).toBe('POST'); // 404 -> ré-enregistrement
  });

  it('ne propage pas les erreurs réseau (Eureka indisponible au démarrage)', async () => {
    let heartbeat: (() => Promise<void>) | undefined;
    jest.spyOn(global, 'setInterval').mockImplementation(((fn: () => Promise<void>) => {
      heartbeat = fn;
      return { unref: jest.fn() } as unknown as NodeJS.Timeout;
    }) as typeof setInterval);
    jest.spyOn(global, 'fetch').mockRejectedValue(new Error('ECONNREFUSED'));
    const errorLog = jest.spyOn(console, 'error').mockImplementation(() => undefined);

    expect(() => initEureka(env)).not.toThrow();
    await flushPromises();
    await heartbeat!();
    await flushPromises();

    expect(errorLog).toHaveBeenCalled();
  });
});

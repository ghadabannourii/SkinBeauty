import { randomUUID } from 'node:crypto';

/**
 * Client Eureka minimal natif (Node >= 18 `fetch`), sans dépendance externe.
 *
 * Remplace `eureka-js-client`, non maintenu, dont la chaîne `request` tire
 * `form-data`/`qs`/`tough-cookie`/`uuid` en versions vulnérables sans correctif
 * disponible. Le protocole de découpage reste Eureka : inscription POST puis
 * heartbeats PUT, avec `instanceId` stable par processus.
 *
 * Convention Eureka : le nom d'application est en MAJUSCULES (ROUTINE-MS).
 * L'enregistrement est NON BLOQUANT : si Eureka est indisponible (dev local),
 * le service continue et un heartbeat réessaiera plus tard.
 */

const HEARTBEAT_INTERVAL_MS = 30_000;
const REQUEST_TIMEOUT_MS = 5_000;

interface EurekaConfig {
  eurekaHost: string;
  eurekaPort: number;
  servicePort: number;
  serviceName: string;
  serviceHostName: string;
  serviceIpAddr: string;
}

export function readEurekaConfig(env: NodeJS.ProcessEnv = process.env): EurekaConfig {
  const eurekaHost = env.EUREKA_HOST ?? 'localhost';
  const eurekaPort = parseInt(env.EUREKA_PORT ?? '8761', 10);
  const servicePort = parseInt(env.PORT ?? '3001', 10);
  const serviceName = env.SERVICE_NAME ?? 'ROUTINE-MS';

  // En Docker, le hostname doit être le nom du service Compose ; en local,
  // `SERVICE_HOST` permet de forcer 'localhost' (correctif préexistant conservé).
  const serviceHostName = env.SERVICE_HOST ?? 'routine-ms';
  const serviceIpAddr = env.SERVICE_IP ?? serviceHostName;

  return { eurekaHost, eurekaPort, servicePort, serviceName, serviceHostName, serviceIpAddr };
}

/** Construit le corps d'inscription au format JSON accepté par Eureka. */
export function buildInstancePayload(config: EurekaConfig, instanceId: string) {
  const { serviceHostName, serviceIpAddr, servicePort, serviceName } = config;
  const baseUrl = `http://${serviceHostName}:${servicePort}`;

  return {
    instance: {
      instanceId,
      app: serviceName,
      hostName: serviceHostName,
      ipAddr: serviceIpAddr,
      status: 'UP',
      port: { $: servicePort, '@enabled': 'true' },
      vipAddress: serviceName.toLowerCase(),
      secureVipAddress: serviceName.toLowerCase(),
      dataCenterInfo: {
        '@class': 'com.netflix.appinfo.InstanceInfo$DefaultDataCenterInfo',
        name: 'MyOwn',
      },
      homePageUrl: `${baseUrl}/`,
      statusPageUrl: `${baseUrl}/api-docs`,
      healthCheckUrl: `${baseUrl}/health`,
    },
  };
}

async function eurekaFetch(url: string, init: RequestInit): Promise<number> {
  const response = await fetch(url, {
    ...init,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  return response.status;
}

export function initEureka(env: NodeJS.ProcessEnv = process.env): void {
  const config = readEurekaConfig(env);
  const instanceId = `${config.serviceName.toLowerCase()}:${config.servicePort}:${randomUUID().slice(0, 8)}`;
  const appPath = `${config.eurekaHost}:${config.eurekaPort}/eureka/apps/${config.serviceName}`;
  const registerUrl = `http://${appPath}`;
  const heartbeatUrl = `http://${appPath}/${instanceId}`;
  const payload = JSON.stringify(buildInstancePayload(config, instanceId));
  const jsonHeaders = { 'Content-Type': 'application/json', Accept: 'application/json' };

  const register = async (): Promise<void> => {
    try {
      const status = await eurekaFetch(registerUrl, { method: 'POST', headers: jsonHeaders, body: payload });
      if (status >= 200 && status < 300) {
        console.log(
          `✅ Service ${config.serviceName} enregistré dans Eureka — hostname: ${config.serviceHostName}:${config.servicePort}`,
        );
      } else {
        console.error(`❌ Enregistrement Eureka refusé (HTTP ${status}) : ${registerUrl}`);
      }
    } catch (error) {
      console.error(
        `❌ Échec de l'enregistrement Eureka (${config.eurekaHost}:${config.eurekaPort}) :`,
        error instanceof Error ? error.message : String(error),
      );
    }
  };

  void register();

  const timer = setInterval(async () => {
    try {
      const status = await eurekaFetch(heartbeatUrl, { method: 'PUT', headers: jsonHeaders });
      if (status === 404) {
        // Le bail a expiré : on se réenregistre avec le même instanceId.
        await register();
      } else if (status >= 400) {
        console.error(`⚠️ Heartbeat Eureka HTTP ${status} pour ${instanceId}`);
      }
    } catch {
      // Eureka indisponible : le prochain heartbeat réessaiera, sans bruit.
    }
  }, HEARTBEAT_INTERVAL_MS);

  // Ne pas empêcher l'arrêt du processus (tests, SIGTERM).
  timer.unref();
}

import { Eureka } from 'eureka-js-client';

/**
 * Initialise et enregistre le microservice auprès du serveur Eureka.
 *
 * Convention Eureka : le nom d'application est en MAJUSCULES (ROUTINE-MS).
 * L'enregistrement est tenté au démarrage mais n'est PAS bloquant :
 * si Eureka est indisponible (ex : en dev local), le service continue.
 */
export function initEureka(): void {
  const eurekaHost = process.env.EUREKA_HOST ?? 'localhost';
  const eurekaPort = parseInt(process.env.EUREKA_PORT ?? '8761', 10);
  const servicePort = parseInt(process.env.PORT ?? '3001', 10);
  const serviceName = process.env.SERVICE_NAME ?? 'ROUTINE-MS';

  // En Docker, le hostname doit être le nom du service Docker Compose
  // En local, on utilise localhost
  const serviceHostName = process.env.SERVICE_HOST ?? 'routine-ms';
  const serviceIpAddr = process.env.SERVICE_IP ?? serviceHostName;

  const instanceId = `${serviceName.toLowerCase()}:${servicePort}`;

  const client = new Eureka({
    instance: {
      app: serviceName,
      instanceId,
      hostName: serviceHostName,   // 'routine-ms' dans Docker, 'localhost' en local
      ipAddr: serviceIpAddr,
      port: {
        $: servicePort,
        '@enabled': true,
      },
      vipAddress: serviceName.toLowerCase(),
      dataCenterInfo: {
        '@class': 'com.netflix.appinfo.InstanceInfo$DefaultDataCenterInfo',
        name: 'MyOwn',
      },
      statusPageUrl: `http://${serviceHostName}:${servicePort}/api-docs`,
      healthCheckUrl: `http://${serviceHostName}:${servicePort}/health`,
      homePageUrl: `http://${serviceHostName}:${servicePort}/`,
    },
    eureka: {
      host: eurekaHost,
      port: eurekaPort,
      servicePath: '/eureka/apps/',
      maxRetries: 5,
      requestRetryDelay: 2000,
    },
  });

  client.start((error: Error) => {
    if (error) {
      console.error(
        `❌ Échec de l'enregistrement Eureka (${eurekaHost}:${eurekaPort}) :`,
        error.message,
      );
    } else {
      console.log(
        `✅ Service ${serviceName} enregistré dans Eureka — hostname: ${serviceHostName}:${servicePort}`,
      );
    }
  });
}

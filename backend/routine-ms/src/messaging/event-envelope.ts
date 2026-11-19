/**
 * Enveloppe d'événement partagée entre routine-ms (producteur) et profil-ms
 * (consommateur). Les champs métier restent au premier niveau pour garder la
 * compatibilité avec les messages historiques.
 */
export interface EventEnvelope {
  /** Identifiant unique de l'événement — sert à l'idempotence côté consommateur. */
  eventId: string;
  /** Type d'événement, pour le routage futur et les dashboards. */
  eventType: 'ingredient_conflict_detected';
  /** Version du contrat — permet une évolution sans casser le consommateur. */
  version: 1;
  /** Horodatage ISO-8601 de production. */
  occurredAt: string;
  /** Corrélation avec l'analyse/routine d'origine (traçage des logs). */
  correlationId: string;
}

/** Construit une enveloppe avec un UUID v4 et un horodatage UTC. */
export function createEnvelope(
  eventType: EventEnvelope['eventType'],
  correlationId: string,
): EventEnvelope {
  return {
    eventId: crypto.randomUUID(),
    eventType,
    version: 1,
    occurredAt: new Date().toISOString(),
    correlationId,
  };
}

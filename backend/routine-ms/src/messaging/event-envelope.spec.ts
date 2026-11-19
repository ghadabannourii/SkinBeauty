import { createEnvelope } from './event-envelope';

describe('Enveloppe d\'événement RabbitMQ', () => {
  it('génère un eventId UUID v4 unique à chaque appel', () => {
    const first = createEnvelope('ingredient_conflict_detected', 'routine-1');
    const second = createEnvelope('ingredient_conflict_detected', 'routine-1');

    expect(first.eventId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
    expect(first.eventId).not.toBe(second.eventId);
  });

  it('porte le type, la version, l\'horodatage et la corrélation', () => {
    const envelope = createEnvelope('ingredient_conflict_detected', 'routine-42');

    expect(envelope.eventType).toBe('ingredient_conflict_detected');
    expect(envelope.version).toBe(1);
    expect(envelope.correlationId).toBe('routine-42');
    expect(Number.isNaN(Date.parse(envelope.occurredAt))).toBe(false);
  });
});

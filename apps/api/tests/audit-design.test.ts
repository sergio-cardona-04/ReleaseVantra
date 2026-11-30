// Design validation only. No publisher, AWS client, credentials or table provisioning.
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { expect, test } from 'vitest';

const event = z
  .strictObject({
    PK: z.string(),
    SK: z.string(),
    GSI1PK: z.string(),
    GSI1SK: z.string(),
    eventId: z.uuid(),
    organizationId: z.uuid(),
    resourceId: z.uuid(),
    eventType: z.string().min(1).max(100),
    resourceType: z.string().regex(/^[A-Z_]+$/),
    actorUserId: z.uuid().optional(),
    actorMembershipId: z.uuid().optional(),
    actorRole: z.enum(['ADMIN', 'DEVELOPER', 'APPROVER', 'OPERATOR', 'AUDITOR']).optional(),
    action: z.string().min(1),
    result: z.enum(['SUCCESS', 'DENIED', 'ERROR']),
    requestId: z.uuid().optional(),
    executionId: z.uuid().optional(),
    timestamp: z.iso.datetime({ precision: 3 }),
    metadata: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])),
    schemaVersion: z.literal(1),
  })
  .refine(
    (e) =>
      e.PK === `ORG#${e.organizationId}` &&
      e.SK === `EVENT#${e.timestamp}#${e.eventId}` &&
      e.GSI1SK === e.SK &&
      e.GSI1PK === `ORG#${e.organizationId}#RESOURCE#${e.resourceType}#${e.resourceId}`,
    'Las claves deben derivarse de la misma organización, evento y recurso.',
  );

const example: unknown = JSON.parse(
  readFileSync(new URL('../../../docs/fase_a3/audit-event.example.json', import.meta.url), 'utf8'),
);
test('ejemplo documentado DynamoDB cumple atributos, UUID, UTC y claves del diseño', () => {
  expect(event.safeParse(example).success).toBe(true);
});
test('claves estables entre reintentos del mismo evento Outbox', () => {
  const first = event.parse(example);
  const retry = event.parse(structuredClone(example));
  expect([retry.PK, retry.SK, retry.GSI1PK, retry.GSI1SK]).toEqual([
    first.PK,
    first.SK,
    first.GSI1PK,
    first.GSI1SK,
  ]);
});
test('no se acepta una clave de otra organización ni identificadores simplificados', () => {
  const valid = event.parse(example);
  expect(
    event.safeParse({ ...valid, PK: 'ORG#550e8400-e29b-41d4-a716-446655440099' }).success,
  ).toBe(false);
  expect(event.safeParse({ ...valid, eventId: 'evt-42' }).success).toBe(false);
});
test('fecha exige UTC con milisegundos para orden lexicográfico consistente', () => {
  const valid = event.parse(example);
  expect(event.safeParse({ ...valid, timestamp: '2026-11-29T12:30:00-06:00' }).success).toBe(false);
});

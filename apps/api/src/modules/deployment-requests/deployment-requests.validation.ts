import { z } from 'zod';
import { pageShape, text } from '../business/validation.js';
const uuid = () => z.uuid().toLowerCase();
export const createRequestSchema = z.strictObject({
  projectId: uuid(),
  environmentId: uuid(),
  versionId: uuid(),
  workflowId: uuid(),
  idempotencyKey: uuid(),
  title: text(1, 200),
  justification: text(10, 8000),
});
export const requestStatuses = ['PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'CANCELLED'] as const;
export const listRequestsSchema = z.strictObject({
  ...pageShape,
  projectId: uuid().optional(),
  environmentId: uuid().optional(),
  status: z.enum(requestStatuses).optional(),
  q: text(1, 100).optional(),
});
export const cancelRequestSchema = z.strictObject({
  reason: z.enum(['SUPERSEDED', 'INCORRECT_REQUEST', 'NO_LONGER_NEEDED']),
});

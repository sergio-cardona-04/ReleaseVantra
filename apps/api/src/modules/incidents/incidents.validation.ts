import { z } from 'zod';
import { changed, pageShape, text } from '../business/validation.js';
const fields = {
  title: text(1, 200),
  description: text(10, 8000),
  severity: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']),
  assignedToMembershipId: z.uuid().nullable().optional(),
};
export const createIncidentSchema = z.strictObject({
  ...fields,
  projectId: z.uuid(),
  pipelineExecutionId: z.uuid().optional(),
});
export const editIncidentSchema = changed({
  ...fields,
  title: fields.title.optional(),
  description: fields.description.optional(),
  severity: fields.severity.optional(),
});
export const incidentStatusSchema = z.strictObject({ status: z.enum(['OPEN', 'INVESTIGATING']) });
export const resolveIncidentSchema = z.strictObject({ resolutionNotes: text(10, 8000) });
export const listIncidentsSchema = z.strictObject({
  ...pageShape,
  projectId: z.uuid().optional(),
  status: z.enum(['OPEN', 'INVESTIGATING', 'RESOLVED', 'CLOSED']).optional(),
  severity: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).optional(),
  q: text(1, 100).optional(),
});

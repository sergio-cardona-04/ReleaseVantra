import { z } from 'zod';
import { changed, nullableText, pageShape, text } from '../business/validation.js';
const projectFields = {
  name: text(1, 150),
  slug: text(1, 100).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  description: nullableText(5000),
  technology: nullableText(100),
  responsibleMembershipId: z.uuid().nullable().optional(),
};
export const createProjectSchema = z.strictObject(projectFields);
export const editProjectSchema = changed({
  ...projectFields,
  name: projectFields.name.optional(),
  slug: projectFields.slug.optional(),
});
export const projectStatusSchema = z.strictObject({
  status: z.enum(['ACTIVE', 'INACTIVE', 'ARCHIVED']),
});
export const listProjectsSchema = z.strictObject({
  ...pageShape,
  status: z.enum(['ACTIVE', 'INACTIVE', 'ARCHIVED']).optional(),
  q: text(1, 100).optional(),
});
export const createEnvironmentSchema = z.strictObject({
  name: text(1, 100),
  code: z.enum(['DEVELOPMENT', 'STAGING', 'PRODUCTION']),
  githubEnvironmentName: nullableText(100),
});
export const editEnvironmentSchema = changed({
  name: text(1, 100).optional(),
  githubEnvironmentName: nullableText(100),
  isActive: z.boolean().optional(),
});
export type CreateProject = z.infer<typeof createProjectSchema>;
export type EditProject = z.infer<typeof editProjectSchema>;

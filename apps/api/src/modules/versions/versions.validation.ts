import { z } from 'zod';
import { changed, nullableText, pageShape, text } from '../business/validation.js';
export const createVersionSchema = z.strictObject({
  repositoryId: z.uuid(),
  versionLabel: text(1, 50).regex(/^[A-Za-z0-9][A-Za-z0-9._+-]*$/),
  commitSha: z
    .string()
    .regex(/^(?:[a-fA-F0-9]{40}|[a-fA-F0-9]{64})$/)
    .transform((value) => value.toLowerCase()),
  sourceRef: text(1, 255).refine(
    (value) =>
      !value.startsWith('-') &&
      !/[\s~^:?*[\\]/.test(value) &&
      !value.includes('..') &&
      !value.includes('@{') &&
      !value.includes('//') &&
      !value.endsWith('/') &&
      !value.endsWith('.') &&
      !value.split('/').some((part) => part.startsWith('.') || part.endsWith('.lock')),
  ),
  releaseNotes: nullableText(8000),
});
export const editVersionSchema = changed({ releaseNotes: nullableText(8000) });
export const listVersionsSchema = z.strictObject({
  ...pageShape,
  verificationStatus: z.enum(['PENDING', 'VERIFIED', 'INVALID']).optional(),
});

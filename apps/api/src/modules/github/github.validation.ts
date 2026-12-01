import { z } from 'zod';
export const externalId = z
  .union([
    z.string().regex(/^[1-9]\d{0,18}$/),
    z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  ])
  .transform(String)
  .refine((s) => BigInt(s) <= 9223372036854775807n);
export const externalInput = z
  .string()
  .regex(/^[1-9]\d{0,18}$/)
  .pipe(z.string().refine((s) => BigInt(s) <= 9223372036854775807n));
export const remoteAccount = z.object({
  id: externalId,
  login: z.string().regex(/^[A-Za-z0-9_.-]{1,255}$/),
  type: z.enum(['User', 'Organization']),
});
export const remoteInstallation = z.object({
  id: externalId,
  app_id: externalId,
  account: remoteAccount,
  created_at: z.iso.datetime({ offset: true }),
  suspended_at: z.iso.datetime({ offset: true }).nullable(),
  permissions: z.record(z.string(), z.string()),
});
export const remoteRepository = z.object({
  id: externalId,
  name: z.string().regex(/^[A-Za-z0-9_.-]{1,255}$/),
  owner: remoteAccount,
  full_name: z.string().max(512),
  default_branch: z.string().min(1).max(255),
  visibility: z.enum(['public', 'private', 'internal']),
  archived: z.boolean(),
  disabled: z.boolean(),
});
export const remoteWorkflow = z.object({
  id: externalId,
  name: z.string().min(1).max(255),
  path: z.string().max(512),
  state: z.enum(['active', 'deleted', 'disabled_fork', 'disabled_inactivity', 'disabled_manually']),
});
export const gitSha = z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/);
export const gitObject = z.object({ sha: gitSha, type: z.enum(['commit', 'tag', 'tree', 'blob']) });
export const startConnectionSchema = z.strictObject({ installationId: externalInput });
export const callbackSchema = z.strictObject({
  state: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  code: z.string().min(1).max(512),
});
export const linkRepositorySchema = z.strictObject({
  installationId: z.uuid(),
  repositoryId: externalInput,
});
export const environmentPermissionSchema = z.strictObject({ isEnabled: z.boolean() });
export type RemoteInstallation = z.infer<typeof remoteInstallation>;
export type RemoteRepository = z.infer<typeof remoteRepository>;

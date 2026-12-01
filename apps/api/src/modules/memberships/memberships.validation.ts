import { z } from 'zod';
import { membershipRoles } from '@releasevantra/shared';

// PostgreSQL JSON timestamps retain their offset and may have microsecond precision.
const timestamp = z.iso.datetime({ offset: true });
export const memberSchema = z.strictObject({
  id: z.uuid(),
  user_id: z.uuid(),
  role: z.enum(membershipRoles),
  status: z.enum(['ACTIVE', 'INVITED', 'REVOKED']),
  joined_at: timestamp.nullable(),
  revoked_at: timestamp.nullable(),
  first_name: z.string(),
  last_name: z.string(),
  email: z.email(),
  user_status: z.enum(['ACTIVE', 'SUSPENDED', 'DISABLED']),
});
export const invitationSchema = z.strictObject({
  id: z.uuid(),
  email: z.email(),
  role: z.enum(membershipRoles),
  status: z.literal('PENDING'),
  expires_at: timestamp,
  created_at: timestamp,
});
const total = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
export const memberListSchema = z.strictObject({ items: z.array(memberSchema), total });
export const invitationListSchema = z.strictObject({ items: z.array(invitationSchema), total });

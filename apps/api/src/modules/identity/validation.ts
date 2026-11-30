import { z } from 'zod';
import { membershipRoles } from '@releasevantra/shared';

export const emailSchema = z
  .email()
  .max(255)
  .transform((value) => value.trim().toLowerCase());
const normalizedEmail = z.string().trim().toLowerCase().pipe(emailSchema);
export const passwordSchema = z.string().min(12).max(128);
export const personSchema = z
  .strictObject({
    firstName: z.string().trim().min(1).max(100),
    lastName: z.string().trim().min(1).max(150),
    email: normalizedEmail,
    password: passwordSchema,
    confirmation: z.string().max(128),
  })
  .refine((person) => person.password === person.confirmation, {
    path: ['confirmation'],
    message: 'Las contraseñas deben coincidir.',
  });
export const organizationSchema = z.strictObject({
  name: z.string().trim().min(1).max(150),
  slug: z
    .string()
    .min(1)
    .max(80)
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
  industry: z.string().trim().min(1).max(100),
  description: z.string().trim().max(2000).optional(),
  timezone: z
    .string()
    .max(80)
    .refine((value) => {
      try {
        new Intl.DateTimeFormat('es', { timeZone: value });
        return true;
      } catch {
        return false;
      }
    }, 'Zona horaria inválida.'),
  plan: z.enum(['TEAM', 'BUSINESS', 'ENTERPRISE']),
});
export const registerSchema = z.strictObject({
  person: personSchema,
  organization: organizationSchema,
});
export const loginSchema = z.strictObject({
  email: normalizedEmail,
  password: z.string().min(1).max(128),
});
export const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const previewSchema = z.strictObject({ token: tokenSchema });
export const acceptSchema = z.strictObject({ token: tokenSchema, person: personSchema.optional() });
export const invitationSchema = z.strictObject({
  email: normalizedEmail,
  role: z.enum(membershipRoles),
});
export const organizationIdSchema = z.uuid();
const organizationIdentity = z.object({
  id: z.uuid(),
  name: z.string(),
  slug: z.string(),
  role: z.enum(membershipRoles),
  membershipId: z.uuid(),
});
export const profileSchema = z.object({
  user: z.object({
    id: z.uuid(),
    firstName: z.string(),
    lastName: z.string(),
    email: z.email(),
    emailVerified: z.boolean(),
  }),
  organizations: z.array(organizationIdentity),
  activeOrganization: organizationIdentity.nullable(),
  session: z.object({ expiresAt: z.string() }),
});

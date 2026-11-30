import {
  membershipRoles,
  type AuthProfile,
  type PublicPlan,
  type OrganizationIdentity,
  type OrganizationRegistration,
  type PersonRegistration,
  type MembershipRole,
} from '@releasevantra/shared';

export class AccessError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;
function organization(value: unknown): value is OrganizationIdentity {
  return (
    record(value) &&
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    typeof value.slug === 'string' &&
    typeof value.membershipId === 'string' &&
    (membershipRoles as readonly unknown[]).includes(value.role)
  );
}
function profile(value: unknown): AuthProfile {
  if (
    !record(value) ||
    !record(value.user) ||
    !record(value.session) ||
    typeof value.session.expiresAt !== 'string' ||
    !['id', 'firstName', 'lastName', 'email'].every(
      (key) => typeof (value.user as Record<string, unknown>)[key] === 'string',
    ) ||
    typeof value.user.emailVerified !== 'boolean' ||
    !Array.isArray(value.organizations) ||
    !value.organizations.every(organization) ||
    (value.activeOrganization !== null && !organization(value.activeOrganization))
  )
    throw new AccessError(
      502,
      'INVALID_RESPONSE',
      'El servicio devolvió una respuesta inesperada.',
    );
  return value as unknown as AuthProfile;
}
async function call(path: string, body?: unknown): Promise<unknown> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const headers: Record<string, string> = {};
    if (body !== undefined) {
      const csrf = await fetch('/api/auth/csrf', {
        credentials: 'same-origin',
        cache: 'no-store',
        signal: controller.signal,
      });
      const data: unknown = await csrf.json();
      if (!csrf.ok || !record(data) || typeof data.csrfToken !== 'string')
        throw new AccessError(
          csrf.status,
          'CSRF_UNAVAILABLE',
          'No se pudo preparar la operación. Actualiza la página.',
        );
      headers['X-CSRF-Token'] = data.csrfToken;
      headers['Content-Type'] = 'application/json';
    }
    const response = await fetch('/api' + path, {
      method: body === undefined ? 'GET' : 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers,
      signal: controller.signal,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    if (response.status === 204) return null;
    const result: unknown = await response.json();
    if (!response.ok) {
      const error = record(result) && record(result.error) ? result.error : undefined;
      throw new AccessError(
        response.status,
        typeof error?.code === 'string' ? error.code : 'ACCESS_ERROR',
        typeof error?.message === 'string' ? error.message : 'No se pudo completar la operación.',
      );
    }
    return result;
  } catch (error) {
    if (error instanceof AccessError) throw error;
    throw new AccessError(
      0,
      'NETWORK_ERROR',
      'No se pudo confirmar la operación. Revisa tu conexión y tu sesión antes de repetirla.',
    );
  } finally {
    clearTimeout(timeout);
  }
}

export const identityApi = {
  me: async () => profile(await call('/auth/me')),
  login: async (email: string, password: string) =>
    profile(await call('/auth/login', { email, password })),
  register: async (person: PersonRegistration, organization: OrganizationRegistration) =>
    profile(await call('/auth/register', { person, organization })),
  logout: async () => {
    await call('/auth/logout', {});
  },
  activate: async (id: string) =>
    profile(await call('/organizations/' + encodeURIComponent(id) + '/activate', {})),
  createOrganization: async (data: OrganizationRegistration) =>
    profile(await call('/organizations', data)),
  plans: async (): Promise<PublicPlan[]> => {
    const data = await call('/plans');
    if (
      !record(data) ||
      !Array.isArray(data.plans) ||
      !data.plans.every(
        (plan) =>
          record(plan) &&
          ['TEAM', 'BUSINESS', 'ENTERPRISE'].includes(String(plan.code)) &&
          typeof plan.name === 'string' &&
          Number.isInteger(plan.priceUsdCents) &&
          (plan.maxUsers === null || Number.isInteger(plan.maxUsers)),
      )
    )
      throw new AccessError(502, 'INVALID_RESPONSE', 'El catálogo no está disponible.');
    return data.plans as PublicPlan[];
  },
  preview: async (token: string) => {
    const data = await call('/invitations/preview', { token });
    if (
      !record(data) ||
      typeof data.organizationName !== 'string' ||
      typeof data.email !== 'string' ||
      typeof data.role !== 'string' ||
      typeof data.expiresAt !== 'string'
    )
      throw new AccessError(502, 'INVALID_RESPONSE', 'No se pudo revisar la invitación.');
    return {
      organizationName: data.organizationName,
      email: data.email,
      role: data.role,
      expiresAt: data.expiresAt,
    };
  },
  accept: async (token: string, person?: PersonRegistration) =>
    profile(await call('/invitations/accept', { token, ...(person ? { person } : {}) })),
  invite: async (id: string, email: string, role: MembershipRole) => {
    const data = await call('/organizations/' + encodeURIComponent(id) + '/invitations', {
      email,
      role,
    });
    if (
      !record(data) ||
      typeof data.invitationUrl !== 'string' ||
      new URL(data.invitationUrl).origin !== window.location.origin
    )
      throw new AccessError(502, 'INVALID_RESPONSE', 'No se pudo obtener el enlace de invitación.');
    return data.invitationUrl;
  },
};

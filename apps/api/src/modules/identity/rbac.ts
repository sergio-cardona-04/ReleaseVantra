import type { MembershipRole } from '@releasevantra/shared';
import type { Request, RequestHandler } from 'express';
import type { AuthProfile } from '@releasevantra/shared';
import { HttpError } from './errors.js';

export const capabilities = {
  ADMIN: [
    'github.read',
    'github.manage',
    'version.verify',
    'policy.read',
    'policy.manage',
    'request.read',
    'organization.read',
    'invitation.create',
    'membership.manage',
    'organization.configure',
    'member.read',
    'subscription.read',
    'subscription.manage',
    'quota.read',
    'project.read',
    'project.manage',
    'version.read',
    'version.write',
    'incident.read',
    'incident.write',
  ],
  DEVELOPER: [
    'github.read',
    'version.verify',
    'policy.read',
    'request.read',
    'request.cancel',
    'organization.read',
    'version.write',
    'request.create',
    'subscription.read',
    'quota.read',
    'project.read',
    'version.read',
    'incident.read',
  ],
  APPROVER: [
    'github.read',
    'policy.read',
    'request.read',
    'organization.read',
    'approval.decide',
    'subscription.read',
    'quota.read',
    'project.read',
    'version.read',
    'incident.read',
  ],
  OPERATOR: [
    'github.read',
    'policy.read',
    'request.read',
    'organization.read',
    'execution.start',
    'subscription.read',
    'quota.read',
    'project.read',
    'version.read',
    'incident.read',
    'incident.write',
  ],
  AUDITOR: [
    'github.read',
    'policy.read',
    'request.read',
    'organization.read',
    'member.read',
    'subscription.read',
    'quota.read',
    'project.read',
    'version.read',
    'incident.read',
  ],
} as const satisfies Record<MembershipRole, readonly string[]>;
export type Capability = (typeof capabilities)[MembershipRole][number];
export const can = (role: MembershipRole, capability: Capability) =>
  (capabilities[role] as readonly string[] | undefined)?.includes(capability) ?? false;
export interface AuthenticatedRequest {
  token: string;
  profile: AuthProfile;
}
const contexts = new WeakMap<Request, AuthenticatedRequest>();
export const setIdentity = (request: Request, context: AuthenticatedRequest) =>
  contexts.set(request, context);
export function identityOf(request: Request) {
  const identity = contexts.get(request);
  if (!identity) throw new HttpError(401, 'UNAUTHENTICATED', 'Inicia sesión para continuar.');
  return identity;
}
export function requireCapability(capability: Capability): RequestHandler {
  return (request, _response, next) => {
    const organization = identityOf(request).profile.activeOrganization;
    if (!organization)
      throw new HttpError(403, 'ORGANIZATION_REQUIRED', 'Selecciona una organización autorizada.');
    if (!can(organization.role, capability))
      throw new HttpError(403, 'FORBIDDEN', 'Tu rol no permite esta operación.');
    next();
  };
}

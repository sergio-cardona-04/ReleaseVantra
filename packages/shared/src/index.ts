/** Salud del proceso HTTP; no representa disponibilidad de servicios externos. */
export interface HealthResponse {
  status: 'ok';
}

export const membershipRoles = ['ADMIN', 'DEVELOPER', 'APPROVER', 'OPERATOR', 'AUDITOR'] as const;
export type MembershipRole = (typeof membershipRoles)[number];
export type PlanCode = 'TEAM' | 'BUSINESS' | 'ENTERPRISE';

export interface OrganizationIdentity {
  id: string;
  name: string;
  slug: string;
  role: MembershipRole;
  membershipId: string;
}

export interface AuthProfile {
  user: { id: string; firstName: string; lastName: string; email: string; emailVerified: boolean };
  organizations: OrganizationIdentity[];
  activeOrganization: OrganizationIdentity | null;
  session: { expiresAt: string };
}

export interface PublicPlan {
  code: PlanCode;
  name: string;
  priceUsdCents: number;
  maxUsers: number | null;
}

export interface OrganizationRegistration {
  name: string;
  slug: string;
  industry: string;
  description?: string | undefined;
  timezone: string;
  plan: PlanCode;
}

export interface PersonRegistration {
  firstName: string;
  lastName: string;
  email: string;
  password: string;
  confirmation: string;
}

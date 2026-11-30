import { hash, verify } from '@node-rs/argon2';
import { z } from 'zod';
import type {
  AuthProfile,
  MembershipRole,
  OrganizationRegistration,
  PersonRegistration,
} from '@releasevantra/shared';
import { createDatabaseClient, withOrganization } from '../../infrastructure/database/client.js';
import type { PrismaClient } from '../../generated/prisma/client.js';
import { requireHttpDatabaseUrl } from '../../config/auth.js';
import { IdentityStore } from './identity-store.js';
import { HttpError } from './errors.js';
import { profileSchema } from './validation.js';
import { randomToken, tokenHash } from './tokens.js';

const hashPassword = (password: string) =>
  hash(password, { algorithm: 2, memoryCost: 19456, timeCost: 2, parallelism: 1 });
export class IdentityService {
  private dummy: Promise<string> | undefined;
  constructor(
    private readonly store: IdentityStore,
    private readonly database: PrismaClient,
  ) {}
  async profile(token: string): Promise<AuthProfile> {
    return profileSchema.parse(await this.store.call('profile', [tokenHash(token)]));
  }
  private async person(person: PersonRegistration) {
    return {
      firstName: person.firstName,
      lastName: person.lastName,
      email: person.email,
      passwordHash: await hashPassword(person.password),
    };
  }
  async register(
    person: PersonRegistration,
    organization: OrganizationRegistration,
    lifetime: number,
  ) {
    const token = randomToken();
    const profile = profileSchema.parse(
      await this.store.call('register', [
        await this.person(person),
        organization,
        tokenHash(token),
        lifetime,
      ]),
    );
    return { profile, token };
  }
  async login(email: string, password: string, lifetime: number) {
    const credential = await this.store.credentials(email);
    this.dummy ??= hashPassword(randomToken());
    const valid = await verify(credential?.password_hash ?? (await this.dummy), password);
    if (!credential || !valid || credential.status !== 'ACTIVE')
      throw new HttpError(401, 'INVALID_CREDENTIALS', 'Correo o contraseña incorrectos.');
    const token = randomToken();
    const profile = profileSchema.parse(
      await this.store.call('login', [
        credential.id,
        credential.password_hash,
        tokenHash(token),
        lifetime,
      ]),
    );
    return { token, profile };
  }
  async logout(token: string) {
    await this.store.call('logout', [tokenHash(token)]);
  }
  async activate(token: string, id: string) {
    return profileSchema.parse(await this.store.call('activate', [tokenHash(token), id]));
  }
  async createOrganization(token: string, data: OrganizationRegistration) {
    return profileSchema.parse(
      await this.store.call('createOrganization', [tokenHash(token), data]),
    );
  }
  async plans() {
    try {
      return (
        await this.database.plans.findMany({
          where: { is_active: true },
          orderBy: { price_usd_cents: 'asc' },
          select: { code: true, name: true, price_usd_cents: true, max_users: true },
        })
      ).map((plan) => ({
        code: plan.code,
        name: plan.name,
        priceUsdCents: plan.price_usd_cents,
        maxUsers: plan.max_users,
      }));
    } catch {
      throw new HttpError(503, 'SERVICE_UNAVAILABLE', 'El catálogo no está disponible.');
    }
  }
  async organization(profile: AuthProfile, id: string) {
    const active = profile.activeOrganization;
    if (!active)
      throw new HttpError(403, 'ORGANIZATION_REQUIRED', 'Selecciona una organización autorizada.');
    if (active.id !== id)
      throw new HttpError(404, 'NOT_FOUND', 'La organización no está disponible.');
    return withOrganization(
      active.id,
      async (tx) => {
        const membership = await tx.memberships.findFirst({
          where: { id: active.membershipId, user_id: profile.user.id, status: 'ACTIVE' },
        });
        const organization = await tx.organizations.findFirst({
          where: { id: active.id, status: 'ACTIVE' },
          select: {
            id: true,
            name: true,
            slug: true,
            industry: true,
            description: true,
            timezone: true,
          },
        });
        if (!membership || !organization)
          throw new HttpError(
            403,
            'ORGANIZATION_REQUIRED',
            'Selecciona una organización autorizada.',
          );
        return { ...organization, role: membership.role };
      },
      this.database,
    );
  }
  async issueInvitation(
    token: string,
    id: string,
    email: string,
    role: MembershipRole,
    origin: string,
  ) {
    const invitationToken = randomToken();
    const invitation = z
      .object({ id: z.uuid(), email: z.email(), role: z.string(), expiresAt: z.string() })
      .parse(
        await this.store.call('issueInvitation', [
          tokenHash(token),
          id,
          email,
          role,
          tokenHash(invitationToken),
        ]),
      );
    return { invitation, invitationUrl: origin + '/invite/' + invitationToken };
  }
  async previewInvitation(token: string) {
    return z
      .object({
        organizationName: z.string(),
        email: z.email(),
        role: z.string(),
        expiresAt: z.string(),
      })
      .parse(await this.store.call('previewInvitation', [tokenHash(token)]));
  }
  async acceptInvitation(
    invitationToken: string,
    session: string | undefined,
    person: PersonRegistration | undefined,
    lifetime: number,
  ) {
    const token = randomToken();
    const profile = profileSchema.parse(
      await this.store.call('acceptInvitation', [
        tokenHash(invitationToken),
        session ? tokenHash(session) : null,
        person ? await this.person(person) : null,
        tokenHash(token),
        lifetime,
      ]),
    );
    return { token, profile };
  }
  async close() {
    await this.store.close();
    await this.database.$disconnect();
  }
}

let service: IdentityService | undefined;
export function getIdentityService() {
  if (!service) {
    try {
      const appUrl = requireHttpDatabaseUrl(process.env.DATABASE_URL, 'releasevantra_app');
      const authUrl = requireHttpDatabaseUrl(process.env.AUTH_DATABASE_URL, 'releasevantra_auth');
      service = new IdentityService(new IdentityStore(authUrl), createDatabaseClient(appUrl));
    } catch {
      throw new HttpError(503, 'SERVICE_UNAVAILABLE', 'El servicio de acceso no está configurado.');
    }
  }
  return service;
}
export async function closeIdentityService() {
  await service?.close();
  service = undefined;
}

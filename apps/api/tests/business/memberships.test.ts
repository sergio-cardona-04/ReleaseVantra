import { randomUUID } from 'node:crypto';
import express from 'express';
import request from 'supertest';
import { expect, test, vi } from 'vitest';
import { MembershipsService } from '../../src/modules/memberships/memberships.service.js';
import type { AuthenticatedRequest } from '../../src/modules/identity/rbac.js';
import { errorHandler } from '../../src/middleware/error-handler.js';

const identity: AuthenticatedRequest = {
  token: 'unit-session',
  profile: {
    user: {
      id: randomUUID(),
      firstName: 'Test',
      lastName: 'User',
      email: 'test@example.com',
      emailVerified: false,
    },
    organizations: [],
    activeOrganization: null,
    session: { expiresAt: '2026-12-01T00:00:00Z' },
  },
};
const member = {
  id: randomUUID(),
  user_id: randomUUID(),
  role: 'ADMIN',
  status: 'ACTIVE',
  joined_at: '2026-11-30T10:00:00.123456+00:00',
  revoked_at: null,
  first_name: 'Test',
  last_name: 'User',
  email: 'test@example.com',
  user_status: 'ACTIVE',
};
const invitation = {
  id: randomUUID(),
  email: 'invite@example.com',
  role: 'AUDITOR',
  status: 'PENDING',
  expires_at: '2026-12-01T00:00:00+00:00',
  created_at: '2026-11-30T00:00:00.123456+00:00',
};
const page = { page: 2, limit: 10 };

test.each([false, true])(
  'list valida y conserva el contrato paginado, invitations=%s',
  async (invitations) => {
    const result = { items: [invitations ? invitation : member], total: 12 };
    const call = vi.fn().mockResolvedValue(result);
    const service = new MembershipsService({ call });
    expect(await service.list(identity, page, null, invitations)).toEqual({ ...result, ...page });
    expect(call).toHaveBeenCalledWith('businessMembers', [
      expect.any(String),
      null,
      10,
      10,
      invitations,
    ]);
  },
);

test.each([
  [false, { items: [{ ...member, password_hash: 'forbidden-secret' }], total: 1 }],
  [true, { items: [{ ...invitation, token_hash: 'forbidden-secret' }], total: 1 }],
  [false, { items: [member], total: 1, debug: 'forbidden-secret' }],
  [false, { items: [{ ...member, role: 'OWNER' }], total: 1 }],
  [false, { items: [{ ...member, joined_at: 'yesterday' }], total: 1 }],
  [false, { items: [{ ...member, user_id: 123 }], total: 1 }],
  [false, { items: [{ ...member, email: null }], total: 1 }],
  [true, { items: [{ ...invitation, status: 'ACCEPTED' }], total: 1 }],
  [true, { items: [member], total: 1 }],
  [false, { items: [invitation], total: 1 }],
  [false, { items: [member], total: '1' }],
  [false, { items: [member], total: -1 }],
  [true, { items: [], total: 0.5 }],
] as const)(
  'una respuesta fuera de contrato falla sin exponer datos: %j %j',
  async (invitations, result) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const service = new MembershipsService({ call: vi.fn().mockResolvedValue(result) });
    const app = express();
    app.get('/list', async (_req, res) =>
      res.json(await service.list(identity, page, null, invitations)),
    );
    app.use(errorHandler);
    const response = await request(app).get('/list').expect(500);
    expect(response.body).toEqual({
      error: { code: 'INTERNAL_ERROR', message: 'No se pudo completar la solicitud.' },
    });
  },
);

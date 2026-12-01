import { z } from 'zod';

const quotaDetails = z.record(
  z.enum(['users', 'projects', 'repositories', 'executions']),
  z.strictObject({
    used: z.number().int().nonnegative(),
    limit: z.number().int().nonnegative().nullable(),
  }),
);
export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly restrictions?: { resource: string; used: number; limit: number }[],
  ) {
    super(message);
  }
}

export function databaseError(error: unknown): never {
  const code =
    typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : '';
  if (code === 'RVQ01') {
    let restrictions: { resource: string; used: number; limit: number }[] = [];
    try {
      const detail =
        typeof error === 'object' && error !== null && 'detail' in error ? error.detail : null;
      const limits = quotaDetails.parse(JSON.parse(typeof detail === 'string' ? detail : 'null'));
      restrictions = Object.entries(limits).flatMap(([resource, value]) =>
        value.limit !== null && value.used > value.limit
          ? [{ resource, used: value.used, limit: value.limit }]
          : [],
      );
    } catch {
      /* Never propagate unvalidated SQL details. */
    }
    throw new HttpError(
      409,
      'QUOTA_EXCEEDED',
      'El uso actual excede los límites del plan solicitado.',
      restrictions,
    );
  }
  const known: Record<string, [number, string, string]> = {
    RV401: [401, 'UNAUTHENTICATED', 'Inicia sesión para continuar.'],
    RV403: [403, 'FORBIDDEN', 'Tu cuenta no tiene permiso para esta operación.'],
    RV404: [404, 'NOT_FOUND', 'El recurso no está disponible.'],
    RV409: [
      409,
      'CONFLICT',
      'La operación entra en conflicto con el estado o las plazas disponibles.',
    ],
    RV422: [422, 'INVALID_INPUT', 'Revisa los datos introducidos.'],
    '23505': [409, 'CONFLICT', 'El correo, identificador o membresía ya está registrado.'],
    '23503': [409, 'CONFLICT', 'Los recursos relacionados no están disponibles.'],
  };
  const match = known[code];
  if (match) throw new HttpError(...match);
  throw new HttpError(
    503,
    'SERVICE_UNAVAILABLE',
    'El servicio de acceso no está disponible. Inténtalo más tarde.',
  );
}

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export function databaseError(error: unknown): never {
  const code =
    typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : '';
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

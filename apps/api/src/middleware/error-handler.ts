import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { HttpError } from '../modules/identity/errors.js';

export const notFound: RequestHandler = (_request, response) => {
  response.status(404).json({
    error: { code: 'NOT_FOUND', message: 'Ruta no encontrada.' },
  });
};

export const errorHandler: ErrorRequestHandler = (error: unknown, _request, response, next) => {
  if (response.headersSent) {
    next(error);
    return;
  }

  if (error instanceof HttpError) {
    if (
      error.status === 429 ||
      ('retryAfter' in error && typeof error.retryAfter === 'number' && error.retryAfter > 0)
    )
      response.set(
        'Retry-After',
        String(
          'retryAfter' in error && typeof error.retryAfter === 'number' && error.retryAfter > 0
            ? error.retryAfter
            : 60,
        ),
      );
    response.status(error.status).json({
      error: {
        code: error.code,
        message: error.message,
        ...(error.restrictions ? { restrictions: error.restrictions } : {}),
      },
    });
    return;
  }
  if (error instanceof ZodError) {
    response.status(422).json({
      error: {
        code: 'INVALID_INPUT',
        message: 'Revisa los campos indicados.',
        fields: [...new Set(error.issues.map((issue) => issue.path.join('.')))],
      },
    });
    return;
  }
  if (
    typeof error === 'object' &&
    error !== null &&
    'type' in error &&
    ['entity.parse.failed', 'entity.too.large'].includes(String(error.type))
  ) {
    const tooLarge = error.type === 'entity.too.large';
    response.status(tooLarge ? 413 : 400).json({
      error: {
        code: tooLarge ? 'BODY_TOO_LARGE' : 'INVALID_JSON',
        message: 'El cuerpo de la solicitud no es válido.',
      },
    });
    return;
  }

  // No imprimir objetos de error ni cuerpos de petición: pueden incluir datos sensibles.
  console.error('[api] Error HTTP no controlado.');
  response.status(500).json({
    error: { code: 'INTERNAL_ERROR', message: 'No se pudo completar la solicitud.' },
  });
};

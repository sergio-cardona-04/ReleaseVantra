import type { Prisma } from '../../generated/prisma/client.js';

/** Callers build an explicit editable-field projection; never pass a request body or row spread. */
export function patchChanges<T extends object>(
  current: T,
  proposed: { [K in keyof T]?: T[K] | undefined },
  auditValueFields: readonly (keyof T)[] = [],
) {
  const data: Partial<T> = {};
  const changedFields: string[] = [];
  const changes: Record<string, Prisma.InputJsonObject> = {};
  for (const key of Object.keys(proposed) as (keyof T & string)[]) {
    const before = current[key];
    const after = proposed[key];
    if (after === undefined || Object.is(before, after)) continue;
    data[key] = after;
    changedFields.push(key);
    // Values are opt-in: free text may contain secrets and is recorded by field name only.
    if (auditValueFields.includes(key) && auditScalar(before) && auditScalar(after))
      changes[key] = { before, after };
  }
  return { data, metadata: { changedFields, changes }, hasChanges: changedFields.length > 0 };
}

function auditScalar(value: unknown): value is string | boolean | number | null {
  return value === null || ['string', 'boolean', 'number'].includes(typeof value);
}

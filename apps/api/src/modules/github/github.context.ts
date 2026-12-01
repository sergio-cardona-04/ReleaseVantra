import { conflict, missing, type BusinessContext } from '../business/context.js';

export const wire = (value: unknown): unknown =>
  JSON.parse(
    JSON.stringify(value, (_key, item: unknown) =>
      typeof item === 'bigint' ? item.toString() : item,
    ),
  );
export async function installationOf(context: BusinessContext, id: string, active = false) {
  const row = missing(await context.tx.github_installations.findFirst({ where: { id } }));
  if (active && row.status !== 'ACTIVE') conflict('La instalación debe estar activa.');
  return row;
}
export async function repositoryOf(context: BusinessContext, id: string, active = false) {
  const row = missing(
    await context.tx.github_repositories.findFirst({
      where: { id },
      include: { github_installations: true, projects: true },
    }),
  );
  if (active && (row.status !== 'ACTIVE' || row.github_installations.status !== 'ACTIVE'))
    conflict('La instalación y el repositorio deben estar activos.');
  return row;
}
export type Installation = Awaited<ReturnType<typeof installationOf>>;
export type Repository = Awaited<ReturnType<typeof repositoryOf>>;
export async function confirmInstallation(context: BusinessContext, before: Installation) {
  const row = await installationOf(context, before.id);
  if (row.integration_revision !== before.integration_revision || row.status !== before.status)
    conflict('La instalación cambió durante la consulta remota. Reintenta.');
  return row;
}
export async function confirmRepository(context: BusinessContext, before: Repository) {
  const row = await repositoryOf(context, before.id);
  if (
    row.integration_revision !== before.integration_revision ||
    row.status !== before.status ||
    row.github_installations.integration_revision !==
      before.github_installations.integration_revision ||
    row.github_installations.status !== before.github_installations.status
  )
    conflict('La integración cambió durante la consulta remota. Reintenta.');
  return row;
}

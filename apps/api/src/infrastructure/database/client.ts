import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, type Prisma } from '../../generated/prisma/client.js';
import { z } from 'zod';

export function createDatabaseClient(connectionString: string, maxConnections = 5) {
  const url = z.url({ protocol: /^postgres(ql)?$/ }).safeParse(connectionString);
  if (!url.success) throw new Error('URL PostgreSQL inválida.');
  return new PrismaClient({
    adapter: new PrismaPg({ connectionString: url.data, max: maxConnections }),
  });
}

let client: PrismaClient | undefined;
export function getDatabase() {
  if (!client) {
    if (!process.env.DATABASE_URL)
      throw new Error('Falta DATABASE_URL para la cuenta de aplicación.');
    client = createDatabaseClient(process.env.DATABASE_URL);
  }
  return client;
}

export async function closeDatabase() {
  await client?.$disconnect();
  client = undefined;
}

/** Internal infrastructure helper, NOT authentication. A4 must validate membership before calling. */
export async function withOrganization<T>(
  organizationId: string,
  work: (transaction: Prisma.TransactionClient) => Promise<T>,
  database = getDatabase(),
) {
  const id = z.uuid().parse(organizationId);
  return database.$transaction(async (transaction) => {
    await transaction.$queryRaw`SELECT set_config('app.organization_id', ${id}, true)`;
    return work(transaction);
  });
}

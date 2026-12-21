import type { Client } from '@libsql/client';
import { runMigrations } from '../../db/migrate.js';

interface MigrationState
{
  client: Client;
  promise: Promise<void>;
}

const globalState = globalThis as typeof globalThis & {
  __techdocsMigration?: MigrationState;
};

/**
 * Ensures database migrations run once per @libsql/client instance across SSR requests.
 */
export async function ensureMigrated(client: Client): Promise<void>
{
  let current = globalState.__techdocsMigration;
  if (!current || current.client !== client)
  {
    const promise = runMigrations(client).catch((err: unknown) =>
    {
      if (globalState.__techdocsMigration?.promise === promise)
      {
        globalState.__techdocsMigration = undefined;
      }
      throw err;
    });
    current = { client, promise };
    globalState.__techdocsMigration = current;
  }

  await current.promise;
}

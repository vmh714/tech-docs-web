import type { Client } from '@libsql/client';
import type { APIRoute } from 'astro';
import { getDbClient } from '../../../../db/client.js';
import { runMigrations } from '../../../../db/migrate.js';
import { getAllHashes } from '../../../../db/repository.js';
import { verifySyncBearerToken } from '../../../lib/auth.js';

export const prerender = false;

let migrationPromise: Promise<void> | null = null;
let migratedClient: Client | null = null;

async function ensureMigrated(client: Client): Promise<void>
{
  if (!migrationPromise || migratedClient !== client)
  {
    migratedClient = client;
    migrationPromise = runMigrations(client).catch((err: unknown) =>
    {
      migrationPromise = null;
      migratedClient = null;
      throw err;
    });
  }

  await migrationPromise;
}

function jsonResponse(payload: unknown, status: number): Response
{
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

export const GET: APIRoute = async ({ request }) =>
{
  const auth = verifySyncBearerToken(request);
  if (!auth.ok)
  {
    return jsonResponse(
      {
        ok: false,
        error: auth.error,
      },
      auth.status,
    );
  }

  try
  {
    const client = getDbClient();
    await ensureMigrated(client);
    const hashes = await getAllHashes(client);

    return jsonResponse(hashes, 200);
  }
  catch (err: unknown)
  {
    const message = err instanceof Error ? err.message : 'Internal server error';
    return jsonResponse(
      {
        ok: false,
        error: message,
      },
      500,
    );
  }
};

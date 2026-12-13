import type { Client } from '@libsql/client';
import type { APIRoute } from 'astro';
import { SearchQuerySchema } from '../../../compiler/schemas.js';
import { getDbClient } from '../../../db/client.js';
import { runMigrations } from '../../../db/migrate.js';
import { searchDocs } from '../../../db/repository.js';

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

function jsonResponse(
  payload: unknown,
  status: number,
  cacheControl: string,
): Response
{
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheControl,
    },
  });
}

export const GET: APIRoute = async ({ request }) =>
{
  const url = new URL(request.url);
  const rawQ = url.searchParams.get('q');
  const rawCollection = url.searchParams.get('collection');
  const rawLimit = url.searchParams.get('limit');

  const parsed = SearchQuerySchema.safeParse({
    q: rawQ ?? undefined,
    collection:
      rawCollection !== null && rawCollection.length > 0 ? rawCollection : undefined,
    limit: rawLimit !== null && rawLimit.length > 0 ? rawLimit : undefined,
  });

  if (!parsed.success)
  {
    return jsonResponse(
      {
        ok: false,
        error: 'Invalid search query parameters',
        issues: parsed.error.issues,
      },
      400,
      'no-store',
    );
  }

  try
  {
    const client = getDbClient();
    await ensureMigrated(client);

    const { q: query, collection: collectionId, limit } = parsed.data;
    const results = await searchDocs(client, {
      query,
      collectionId,
      limit,
    });

    return jsonResponse(
      {
        query,
        results,
      },
      200,
      'public, s-maxage=15, stale-while-revalidate=60',
    );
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
      'no-store',
    );
  }
};

import type { Client } from '@libsql/client';
import type { APIRoute } from 'astro';
import { SyncBatchPayloadSchema } from '../../../../compiler/schemas.js';
import { getDbClient } from '../../../../db/client.js';
import { runMigrations } from '../../../../db/migrate.js';
import { applySyncBatch, type SyncBatchInput } from '../../../../db/repository.js';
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

export const POST: APIRoute = async ({ request }) =>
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

  let rawBody: unknown;
  try
  {
    rawBody = await request.json();
  }
  catch
  {
    return jsonResponse(
      {
        ok: false,
        error: 'Invalid JSON body',
      },
      400,
    );
  }

  const parsed = SyncBatchPayloadSchema.safeParse(rawBody);
  if (!parsed.success)
  {
    return jsonResponse(
      {
        ok: false,
        error: 'Invalid sync batch payload',
        issues: parsed.error.issues,
      },
      400,
    );
  }

  try
  {
    const client = getDbClient();
    await ensureMigrated(client);

    const { collections, upsertDocs, deleteDocIds, deleteCollectionIds, syncTimestamp } =
      parsed.data;

    const batchInput: SyncBatchInput = {
      collections: collections.map((collection) => ({
        id: collection.id,
        title: collection.title,
        icon: collection.icon,
        tag: collection.tag,
        description: collection.description,
        category: collection.category,
        subcategory: collection.subcategory,
        sortOrder: collection.sortOrder,
        configHash: collection.configHash,
        updatedAt: syncTimestamp,
      })),
      upsertDocs: upsertDocs.map((doc) => ({
        id: doc.id,
        collectionId: doc.collectionId,
        slug: doc.slug,
        docOrder: doc.docOrder,
        chapterLabel: doc.chapterLabel,
        title: doc.title,
        tag: doc.tag,
        mode: doc.mode,
        canonicalHtml: doc.canonicalHtml,
        headings: doc.headings.map((heading) => ({
          id: heading.id,
          text: heading.text,
          depth: heading.level,
        })),
        plainText: doc.plainText,
        searchAscii: doc.searchAscii,
        sourceRelPath: doc.sourceRelPath,
        contentHash: doc.contentHash,
        asciiPendingCount: doc.asciiPendingCount,
        brokenFenceCount: doc.brokenFenceCount,
        prevSlug: doc.prevSlug,
        nextSlug: doc.nextSlug,
        updatedAt: syncTimestamp,
      })),
      deleteDocIds,
      deleteCollectionIds,
      syncTimestamp,
    };

    const result = await applySyncBatch(client, batchInput);

    return jsonResponse(
      {
        ok: true,
        ...result,
      },
      200,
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
    );
  }
};

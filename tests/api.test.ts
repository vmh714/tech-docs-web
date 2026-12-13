import { existsSync, readdirSync, unlinkSync } from 'node:fs';
import { resolve } from 'node:path';
import type { APIContext } from 'astro';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getDbClient } from '../db/client.js';
import { getCollectionById } from '../db/repository.js';
import { normalizeVietnameseSearchText } from '../src/lib/vietnamese.js';
import { GET as getHealth } from '../src/pages/api/health.js';
import { GET as getSearch } from '../src/pages/api/search.js';
import { POST as postSyncBatch } from '../src/pages/api/sync/batch.js';
import { GET as getSyncHashes } from '../src/pages/api/sync/hashes.js';

const TEST_RUN_ID = `${Date.now()}`;
const TEMP_DB_PREFIX = `test-api-${TEST_RUN_ID}`;
const TEMP_DB_URL = `file:./.local/${TEMP_DB_PREFIX}.db`;
const TEST_API_KEY = 'test-secret-key';

function createApiContext(request: Request): APIContext
{
  return {
    request,
    url: new URL(request.url),
    params: {},
    props: {},
  } as unknown as APIContext;
}

describe('Backend API endpoints (/api/*)', () =>
{
  let previousDbUrl: string | undefined;
  let previousSyncApiKey: string | undefined;

  beforeAll(() =>
  {
    previousDbUrl = process.env.TURSO_DATABASE_URL;
    previousSyncApiKey = process.env.SYNC_API_KEY;
    process.env.TURSO_DATABASE_URL = TEMP_DB_URL;
    process.env.SYNC_API_KEY = TEST_API_KEY;
  });

  afterAll(() =>
  {
    try
    {
      getDbClient().close();
    }
    catch
    {
      // Ignore if client was never initialized or already closed
    }

    if (previousDbUrl === undefined)
    {
      Reflect.deleteProperty(process.env, 'TURSO_DATABASE_URL');
    }
    else
    {
      process.env.TURSO_DATABASE_URL = previousDbUrl;
    }

    if (previousSyncApiKey === undefined)
    {
      Reflect.deleteProperty(process.env, 'SYNC_API_KEY');
    }
    else
    {
      process.env.SYNC_API_KEY = previousSyncApiKey;
    }

    const localDir = resolve(process.cwd(), '.local');
    if (existsSync(localDir))
    {
      for (const entry of readdirSync(localDir))
      {
        if (entry.startsWith(TEMP_DB_PREFIX))
        {
          try
          {
            unlinkSync(resolve(localDir, entry));
          }
          catch
          {
            // Ignore cleanup errors on already-removed SQLite journal files
          }
        }
      }
    }
  });

  it('GET /api/health returns 200 with schemaVersion 1 and initial zero counts', async () =>
  {
    const req = new Request('http://localhost/api/health');
    const res = await getHealth(createApiContext(req));

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      ok: boolean;
      schemaVersion: number;
      totalCollections: number;
      totalDocs: number;
      lastSyncAt: string | null;
    };

    expect(body).toEqual({
      ok: true,
      schemaVersion: 1,
      totalCollections: 0,
      totalDocs: 0,
      lastSyncAt: null,
    });
  });

  it('GET /api/sync/hashes and POST /api/sync/batch return 401 on missing or wrong Bearer token and 503 when unconfigured', async () =>
  {
    const hashesNoAuth = await getSyncHashes(
      createApiContext(new Request('http://localhost/api/sync/hashes')),
    );
    expect(hashesNoAuth.status).toBe(401);
    expect(hashesNoAuth.headers.get('cache-control')).toBe('no-store');

    const hashesWrongAuth = await getSyncHashes(
      createApiContext(
        new Request('http://localhost/api/sync/hashes', {
          headers: { Authorization: 'Bearer wrong-key' },
        }),
      ),
    );
    expect(hashesWrongAuth.status).toBe(401);

    const batchNoAuth = await postSyncBatch(
      createApiContext(
        new Request('http://localhost/api/sync/batch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        }),
      ),
    );
    expect(batchNoAuth.status).toBe(401);
    expect(batchNoAuth.headers.get('cache-control')).toBe('no-store');

    const batchWrongAuth = await postSyncBatch(
      createApiContext(
        new Request('http://localhost/api/sync/batch', {
          method: 'POST',
          headers: {
            Authorization: 'Bearer invalid-token',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({}),
        }),
      ),
    );
    expect(batchWrongAuth.status).toBe(401);

    process.env.SYNC_API_KEY = '';
    try
    {
      const hashesUnconfigured = await getSyncHashes(
        createApiContext(
          new Request('http://localhost/api/sync/hashes', {
            headers: { Authorization: `Bearer ${TEST_API_KEY}` },
          }),
        ),
      );
      expect(hashesUnconfigured.status).toBe(503);
    }
    finally
    {
      process.env.SYNC_API_KEY = TEST_API_KEY;
    }
  });

  it('POST /api/sync/batch returns 400 on invalid JSON or invalid Zod payload', async () =>
  {
    const invalidJsonRes = await postSyncBatch(
      createApiContext(
        new Request('http://localhost/api/sync/batch', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${TEST_API_KEY}`,
            'Content-Type': 'application/json',
          },
          body: '{not-valid-json',
        }),
      ),
    );
    expect(invalidJsonRes.status).toBe(400);

    const invalidZodRes = await postSyncBatch(
      createApiContext(
        new Request('http://localhost/api/sync/batch', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${TEST_API_KEY}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            collections: [{ id: 'INVALID-ID!' }],
            upsertDocs: [],
            deleteDocIds: [],
            syncTimestamp: '',
          }),
        }),
      ),
    );
    expect(invalidZodRes.status).toBe(400);
    const body = (await invalidZodRes.json()) as {
      ok: boolean;
      issues?: unknown[];
    };
    expect(body.ok).toBe(false);
    expect(Array.isArray(body.issues)).toBe(true);
    expect((body.issues ?? []).length).toBeGreaterThan(0);
  });

  it('POST /api/sync/batch updates DB and GET /api/sync/hashes reflects exact hashes', async () =>
  {
    const plainText =
      'Quản lý bộ nhớ trong Rust sử dụng ownership, borrowing và slice &[u8] an toàn.';
    const title = 'Quản lý bộ nhớ Rust';
    const syncTimestamp = '2026-12-13T08:55:00.000Z';

    const batchPayload = {
      collections: [
        {
          id: 'rust_sys',
          title: 'Rust Systems',
          icon: '🦀',
          tag: 'Rust',
          description: 'Hệ thống và bộ nhớ an toàn',
          category: 'Programming Language Knowledge',
          subcategory: 'Rust',
          sortOrder: 1,
          configHash: 'col-hash-rust-sys-v1',
        },
        {
          id: 'default_notes',
          title: 'Default Notes',
          icon: '📝',
          tag: 'Notes',
          description: 'Omitted category and subcategory',
          sortOrder: 2,
          configHash: 'col-hash-default-notes-v1',
        },
      ],
      upsertDocs: [
        {
          id: 'rust_sys/01_bo_nho',
          collectionId: 'rust_sys',
          slug: '01_bo_nho',
          docOrder: 1,
          chapterLabel: '01',
          title,
          tag: 'Rust',
          mode: 'article' as const,
          canonicalHtml: '<div class="canonical-article"><h1>Quản lý bộ nhớ Rust</h1></div>',
          headings: [
            { level: 2 as const, id: 'ownership', text: 'Ownership' },
          ],
          plainText,
          searchAscii: normalizeVietnameseSearchText(`${title} ${plainText}`),
          sourceRelPath: '01_bo_nho.md',
          contentHash: 'doc-hash-bo-nho-v1',
          asciiPendingCount: 0,
          brokenFenceCount: 0,
          prevSlug: null,
          nextSlug: null,
        },
      ],
      deleteDocIds: [],
      syncTimestamp,
    };

    const batchRes = await postSyncBatch(
      createApiContext(
        new Request('http://localhost/api/sync/batch', {
          method: 'POST',
          headers: {
            Authorization: `bearer ${TEST_API_KEY}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(batchPayload),
        }),
      ),
    );

    expect(batchRes.status).toBe(200);
    expect(batchRes.headers.get('cache-control')).toBe('no-store');
    const batchBody = (await batchRes.json()) as {
      ok: boolean;
      upserted: number;
      deleted: number;
      durationMs: number;
    };
    expect(batchBody.ok).toBe(true);
    expect(batchBody.upserted).toBe(1);
    expect(batchBody.deleted).toBe(0);
    expect(typeof batchBody.durationMs).toBe('number');

    const hashesRes = await getSyncHashes(
      createApiContext(
        new Request('http://localhost/api/sync/hashes', {
          headers: { Authorization: `Bearer ${TEST_API_KEY}` },
        }),
      ),
    );
    expect(hashesRes.status).toBe(200);
    expect(hashesRes.headers.get('cache-control')).toBe('no-store');

    const hashesBody = (await hashesRes.json()) as {
      collections: Record<string, string>;
      docs: Record<string, string>;
    };
    expect(hashesBody).toEqual({
      collections: {
        rust_sys: 'col-hash-rust-sys-v1',
        default_notes: 'col-hash-default-notes-v1',
      },
      docs: {
        'rust_sys/01_bo_nho': 'doc-hash-bo-nho-v1',
      },
    });

    const client = getDbClient();
    const rustCol = await getCollectionById(client, 'rust_sys');
    expect(rustCol?.category).toBe('Programming Language Knowledge');
    expect(rustCol?.subcategory).toBe('Rust');

    const defaultCol = await getCollectionById(client, 'default_notes');
    expect(defaultCol?.category).toBe('General');
    expect(defaultCol?.subcategory).toBe('');

    const healthRes = await getHealth(
      createApiContext(new Request('http://localhost/api/health')),
    );
    expect(healthRes.status).toBe(200);
    const healthBody = (await healthRes.json()) as {
      ok: boolean;
      schemaVersion: number;
      totalCollections: number;
      totalDocs: number;
      lastSyncAt: string | null;
    };
    expect(healthBody).toEqual({
      ok: true,
      schemaVersion: 1,
      totalCollections: 2,
      totalDocs: 1,
      lastSyncAt: syncTimestamp,
    });
  });

  it('GET /api/search matches Vietnamese queries both without and with diacritics', async () =>
  {
    const asciiRes = await getSearch(
      createApiContext(new Request('http://localhost/api/search?q=bo+nho')),
    );
    expect(asciiRes.status).toBe(200);
    expect(asciiRes.headers.get('cache-control')).toBe(
      'public, s-maxage=15, stale-while-revalidate=60',
    );
    const asciiBody = (await asciiRes.json()) as {
      query: string;
      results: Array<{
        docId: string;
        collectionId: string;
        collectionTag: string;
        slug: string;
        title: string;
        snippet: string;
        url: string;
      }>;
    };
    expect(asciiBody.query).toBe('bo nho');
    expect(asciiBody.results.length).toBe(1);
    expect(asciiBody.results[0].docId).toBe('rust_sys/01_bo_nho');
    expect(asciiBody.results[0].url).toBe('/rust_sys/01_bo_nho/');

    const diacriticRes = await getSearch(
      createApiContext(new Request('http://localhost/api/search?q=b%E1%BB%99+nh%E1%BB%9B')),
    );
    expect(diacriticRes.status).toBe(200);
    expect(diacriticRes.headers.get('cache-control')).toBe(
      'public, s-maxage=15, stale-while-revalidate=60',
    );
    const diacriticBody = (await diacriticRes.json()) as typeof asciiBody;
    expect(diacriticBody.query).toBe('bộ nhớ');
    expect(diacriticBody.results.length).toBe(1);
    expect(diacriticBody.results[0].docId).toBe('rust_sys/01_bo_nho');

    const invalidLimitRes = await getSearch(
      createApiContext(new Request('http://localhost/api/search?q=bo+nho&limit=500')),
    );
    expect(invalidLimitRes.status).toBe(400);
  });
});

import { existsSync, readFileSync, readdirSync, unlinkSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Client } from '@libsql/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDbClient } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';
import { SCHEMA_SQL } from '../db/schema.js';
import {
  applySyncBatch,
  getAllHashes,
  getCollectionById,
  getDocBySlug,
  getHealthStats,
  listCollections,
  listDocsByCollection,
  searchDocs,
  type CollectionRecord,
  type DocRecord,
} from '../db/repository.js';
import { normalizeVietnameseSearchText, sanitizeFtsQuery } from '../src/lib/vietnamese.js';

const TEMP_DB_NAME = `test-repo-${Date.now()}.db`;
const TEMP_DB_REL_URL = `file:./.local/${TEMP_DB_NAME}`;

function makeDoc(overrides: Partial<DocRecord> & Pick<DocRecord, 'id' | 'collectionId' | 'slug' | 'title' | 'plainText'>): DocRecord
{
  return {
    docOrder: 1,
    chapterLabel: '01',
    tag: 'Rust',
    mode: 'article',
    canonicalHtml: `<div class="canonical-article"><h1>${overrides.title}</h1></div>`,
    headings: [{ id: 'tong-quan', text: 'Tổng quan', depth: 2 }],
    searchAscii: normalizeVietnameseSearchText(`${overrides.title} ${overrides.plainText}`),
    sourceRelPath: `${overrides.slug}.md`,
    contentHash: `hash-${overrides.id}`,
    asciiPendingCount: 0,
    brokenFenceCount: 0,
    prevSlug: null,
    nextSlug: null,
    updatedAt: '2026-12-13T09:00:00.000Z',
    ...overrides,
  };
}

describe('Database layer & Vietnamese FTS5 folding', () =>
{
  let client: Client;

  beforeAll(async () =>
  {
    client = createDbClient(TEMP_DB_REL_URL);
    await runMigrations(client);
  });

  afterAll(() =>
  {
    client.close();
    const localDir = resolve(process.cwd(), '.local');
    if (existsSync(localDir))
    {
      for (const entry of readdirSync(localDir))
      {
        if (entry.startsWith('test-repo-'))
        {
          try
          {
            unlinkSync(resolve(localDir, entry));
          }
          catch
          {
            // Ignore cleanup errors on already-removed journal files
          }
        }
      }
    }
  });

  it('normalizes Vietnamese text including đ/Đ and sanitizes FTS5 queries safely', () =>
  {
    expect(normalizeVietnameseSearchText('  Điều Khiển Bộ Nhớ & Đọc Ghi  ')).toBe(
      'dieu khien bo nho & doc ghi',
    );
    expect(normalizeVietnameseSearchText('Lập trình hệ thống')).toBe('lap trinh he thong');

    expect(sanitizeFtsQuery('C++')).toBe('"C"*');
    expect(sanitizeFtsQuery('&[u8]')).toBe('"u8"*');
    expect(sanitizeFtsQuery('lập trình')).toBe('"lập"* "trình"*');
    expect(sanitizeFtsQuery('NOT OR AND () * : - + ^')).toBe('"NOT"* "OR"* "AND"*');
    expect(sanitizeFtsQuery('*** +++ --- &[ ]')).toBe('');
  });

  it('runs migrations idempotently', async () =>
  {
    await expect(runMigrations(client)).resolves.toBeUndefined();

    const tablesRes = await client.execute(
      "SELECT name FROM sqlite_master WHERE type IN ('table', 'index') ORDER BY name ASC",
    );
    const names = tablesRes.rows.map((r) => String(r.name));
    expect(names).toContain('collections');
    expect(names).toContain('docs');
    expect(names).toContain('docs_fts');
    expect(names).toContain('sync_meta');
    expect(names).toContain('idx_docs_collection_order');
  });

  it('performs atomic batch upsert, hash tracking, collection listing, and doc queries', async () =>
  {
    const collections: CollectionRecord[] = [
      {
        id: 'rust',
        title: 'Rust Systems',
        icon: '🦀',
        tag: 'Rust',
        description: 'Ownership and &[u8] slices',
        category: 'Programming Language Knowledge',
        subcategory: 'Rust',
        sortOrder: 2,
        configHash: 'col-hash-rust-1',
        updatedAt: '2026-12-13T09:00:00.000Z',
      },
      {
        id: 'cpp',
        title: 'C++ Core',
        icon: '⚙️',
        tag: 'C++',
        description: 'Modern C++ memory model',
        sortOrder: 1,
        configHash: 'col-hash-cpp-1',
        updatedAt: '2026-12-13T09:00:00.000Z',
      },
    ];

    const docs: DocRecord[] = [
      makeDoc({
        id: 'rust/01_bo_nho',
        collectionId: 'rust',
        slug: '01_bo_nho',
        docOrder: 1,
        chapterLabel: '01',
        title: 'Quản lý bộ nhớ và &[u8] slice',
        tag: 'Rust',
        plainText: 'Rust quản lý bộ nhớ qua ownership, borrowing và &[u8] slice không cần GC.',
        nextSlug: '02_dieu_khien',
      }),
      makeDoc({
        id: 'rust/02_dieu_khien',
        collectionId: 'rust',
        slug: '02_dieu_khien',
        docOrder: 2,
        chapterLabel: '02',
        title: 'Luồng điều khiển và Match',
        tag: 'Rust',
        mode: 'standalone',
        plainText: 'Cấu trúc điều khiển luồng thực thi trong Rust và pattern matching.',
        prevSlug: '01_bo_nho',
      }),
      makeDoc({
        id: 'cpp/01_cpp_intro',
        collectionId: 'cpp',
        slug: '01_cpp_intro',
        docOrder: 1,
        chapterLabel: '01',
        title: 'Lập trình C++ và con trỏ',
        tag: 'C++',
        plainText: 'C++ hỗ trợ RAII và quản lý bộ nhớ thủ công hiệu năng cao.',
      }),
    ];

    const syncRes = await applySyncBatch(client, {
      collections,
      upsertDocs: docs,
      deleteDocIds: [],
      syncTimestamp: '2026-12-13T09:05:00.000Z',
    });

    expect(syncRes.upserted).toBe(3);
    expect(syncRes.deleted).toBe(0);

    const hashes = await getAllHashes(client);
    expect(hashes.collections).toEqual({
      rust: 'col-hash-rust-1',
      cpp: 'col-hash-cpp-1',
    });
    expect(hashes.docs).toEqual({
      'rust/01_bo_nho': 'hash-rust/01_bo_nho',
      'rust/02_dieu_khien': 'hash-rust/02_dieu_khien',
      'cpp/01_cpp_intro': 'hash-cpp/01_cpp_intro',
    });

    const listedCols = await listCollections(client);
    expect(listedCols.map((c) => c.id)).toEqual(['cpp', 'rust']);
    expect(listedCols[0].category).toBe('General');
    expect(listedCols[0].subcategory).toBe('');
    expect(listedCols[0].docCount).toBe(1);
    expect(listedCols[0].firstSlug).toBe('01_cpp_intro');
    expect(listedCols[1].category).toBe('Programming Language Knowledge');
    expect(listedCols[1].subcategory).toBe('Rust');
    expect(listedCols[1].docCount).toBe(2);
    expect(listedCols[1].firstSlug).toBe('01_bo_nho');

    const rustCol = await getCollectionById(client, 'rust');
    expect(rustCol?.title).toBe('Rust Systems');
    expect(rustCol?.category).toBe('Programming Language Knowledge');
    expect(rustCol?.subcategory).toBe('Rust');

    const cppCol = await getCollectionById(client, 'cpp');
    expect(cppCol?.category).toBe('General');
    expect(cppCol?.subcategory).toBe('');

    const rustDocs = await listDocsByCollection(client, 'rust');
    expect(rustDocs.map((d) => d.slug)).toEqual(['01_bo_nho', '02_dieu_khien']);

    const doc = await getDocBySlug(client, 'rust', '01_bo_nho');
    expect(doc).not.toBeNull();
    expect(doc?.headings).toEqual([{ id: 'tong-quan', text: 'Tổng quan', depth: 2 }]);

    const stats = await getHealthStats(client);
    expect(stats).toEqual({
      schemaVersion: 1,
      totalCollections: 2,
      totalDocs: 3,
      lastSyncAt: '2026-12-13T09:05:00.000Z',
    });
  });

  it('searches Vietnamese with and without diacritics, handles special chars, and filters by collection', async () =>
  {
    const boNhoDiacritic = await searchDocs(client, { query: 'bộ nhớ' });
    expect(boNhoDiacritic.length).toBeGreaterThanOrEqual(2);
    expect(boNhoDiacritic.map((r) => r.docId)).toContain('rust/01_bo_nho');

    const boNhoAscii = await searchDocs(client, { query: 'bo nho' });
    expect(boNhoAscii.map((r) => r.docId)).toContain('rust/01_bo_nho');
    expect(boNhoAscii.map((r) => r.docId)).toContain('cpp/01_cpp_intro');

    const dieuKhienDiacritic = await searchDocs(client, { query: 'điều khiển' });
    expect(dieuKhienDiacritic.map((r) => r.docId)).toEqual(['rust/02_dieu_khien']);
    expect(dieuKhienDiacritic[0].url).toBe('/standalone/rust/02_dieu_khien');

    const dieuKhienAscii = await searchDocs(client, { query: 'dieu khien' });
    expect(dieuKhienAscii.map((r) => r.docId)).toEqual(['rust/02_dieu_khien']);

    const cppResults = await searchDocs(client, { query: 'C++' });
    expect(cppResults.map((r) => r.docId)).toContain('cpp/01_cpp_intro');

    const sliceResults = await searchDocs(client, { query: '&[u8]' });
    expect(sliceResults.map((r) => r.docId)).toEqual(['rust/01_bo_nho']);
    expect(sliceResults[0].url).toBe('/rust/01_bo_nho/');

    const filtered = await searchDocs(client, { query: 'bo nho', collectionId: 'cpp' });
    expect(filtered.map((r) => r.docId)).toEqual(['cpp/01_cpp_intro']);

    const empty = await searchDocs(client, { query: '+++ *** ()' });
    expect(empty).toEqual([]);
  });

  it('updates deltas and cascades deletions cleanly out of docs and docs_fts', async () =>
  {
    const deltaRes = await applySyncBatch(client, {
      collections: [],
      upsertDocs: [
        makeDoc({
          id: 'rust/01_bo_nho',
          collectionId: 'rust',
          slug: '01_bo_nho',
          docOrder: 1,
          chapterLabel: '01',
          title: 'Quản lý tài nguyên RAII',
          tag: 'Rust',
          plainText: 'Bài viết đã đổi nội dung sang RAII và Drop trait.',
          contentHash: 'hash-rust/01_bo_nho-v2',
        }),
      ],
      deleteDocIds: ['rust/02_dieu_khien'],
      syncTimestamp: '2026-12-13T09:10:00.000Z',
    });

    expect(deltaRes.upserted).toBe(1);
    expect(deltaRes.deleted).toBe(1);

    const deletedDoc = await getDocBySlug(client, 'rust', '02_dieu_khien');
    expect(deletedDoc).toBeNull();

    const deletedSearch = await searchDocs(client, { query: 'dieu khien' });
    expect(deletedSearch).toEqual([]);

    const oldSliceSearch = await searchDocs(client, { query: '&[u8]' });
    expect(oldSliceSearch).toEqual([]);

    const newDropSearch = await searchDocs(client, { query: 'Drop trait' });
    expect(newDropSearch.map((r) => r.docId)).toEqual(['rust/01_bo_nho']);

    const hashes = await getAllHashes(client);
    expect(hashes.docs['rust/01_bo_nho']).toBe('hash-rust/01_bo_nho-v2');
    expect(hashes.docs['rust/02_dieu_khien']).toBeUndefined();
  });

  it('upgrades a legacy collections table lacking category/subcategory without losing rows', async () =>
  {
    const legacyUrl = `file:./.local/test-repo-legacy-${Date.now()}.db`;
    const legacyClient = createDbClient(legacyUrl);

    try
    {
      await legacyClient.execute(`
        CREATE TABLE collections (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          icon TEXT NOT NULL,
          tag TEXT NOT NULL,
          description TEXT NOT NULL,
          sort_order INTEGER NOT NULL DEFAULT 0,
          config_hash TEXT NOT NULL,
          updated_at TEXT NOT NULL
        )
      `);

      await legacyClient.execute({
        sql: `
          INSERT INTO collections (id, title, icon, tag, description, sort_order, config_hash, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `,
        args: ['legacy_tlpi', 'Legacy TLPI', '🐧', 'TLPI', 'Preserved row', 0, 'legacy-hash', '2026-12-01T00:00:00.000Z'],
      });

      await runMigrations(legacyClient);
      await runMigrations(legacyClient);

      const migrated = await getCollectionById(legacyClient, 'legacy_tlpi');
      expect(migrated).not.toBeNull();
      expect(migrated?.title).toBe('Legacy TLPI');
      expect(migrated?.description).toBe('Preserved row');
      expect(migrated?.category).toBe('General');
      expect(migrated?.subcategory).toBe('');
    }
    finally
    {
      legacyClient.close();
    }
  });

  it('keeps bundled SCHEMA_SQL synchronized with db/schema.sql', () =>
  {
    const fileSql = readFileSync(resolve(process.cwd(), 'db/schema.sql'), 'utf-8');
    expect(SCHEMA_SQL.replace(/\r\n/g, '\n').trim()).toBe(fileSql.replace(/\r\n/g, '\n').trim());
  });
});

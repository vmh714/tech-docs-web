import type { Client, Row } from '@libsql/client';
import {
  extractSearchTokens,
  normalizeVietnameseSearchText,
  sanitizeFtsQuery,
} from '../src/lib/vietnamese.js';

export interface TocHeading
{
  id: string;
  text: string;
  depth: number;
}

export interface CollectionRecord
{
  id: string;
  title: string;
  icon: string;
  tag: string;
  description: string;
  category?: string;
  subcategory?: string;
  sortOrder: number;
  configHash: string;
  updatedAt: string;
}

export interface CollectionSummary extends CollectionRecord
{
  category: string;
  subcategory: string;
  docCount: number;
  firstSlug: string | null;
}

export interface DocRecord
{
  id: string;
  collectionId: string;
  slug: string;
  docOrder: number;
  chapterLabel: string;
  title: string;
  tag: string;
  mode: 'article' | 'standalone';
  canonicalHtml: string;
  headings: TocHeading[];
  plainText: string;
  searchAscii: string;
  sourceRelPath: string;
  contentHash: string;
  asciiPendingCount: number;
  brokenFenceCount: number;
  prevSlug: string | null;
  nextSlug: string | null;
  updatedAt: string;
}

export interface DocListItem
{
  id: string;
  collectionId: string;
  slug: string;
  docOrder: number;
  chapterLabel: string;
  title: string;
  tag: string;
  mode: 'article' | 'standalone';
  prevSlug: string | null;
  nextSlug: string | null;
  updatedAt: string;
}

export interface SyncBatchInput
{
  collections: CollectionRecord[];
  upsertDocs: DocRecord[];
  deleteDocIds: string[];
  deleteCollectionIds?: string[];
  syncTimestamp: string;
}

export interface SyncBatchResult
{
  upserted: number;
  deleted: number;
  durationMs: number;
}

export interface SearchResultItem
{
  docId: string;
  collectionId: string;
  collectionTag: string;
  slug: string;
  title: string;
  snippet: string;
  url: string;
}

export interface HealthStats
{
  schemaVersion: number;
  totalCollections: number;
  totalDocs: number;
  lastSyncAt: string | null;
}

function asString(value: unknown, fallback = ''): string
{
  if (typeof value === 'string')
  {
    return value;
  }
  if (typeof value === 'number' || typeof value === 'bigint')
  {
    return String(value);
  }
  return fallback;
}

function asNullableString(value: unknown): string | null
{
  if (value === null || value === undefined)
  {
    return null;
  }
  return asString(value);
}

function asNumber(value: unknown, fallback = 0): number
{
  if (typeof value === 'number')
  {
    return Number.isFinite(value) ? value : fallback;
  }
  if (typeof value === 'bigint')
  {
    return Number(value);
  }
  if (typeof value === 'string')
  {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  return fallback;
}

function asDocMode(value: unknown): 'article' | 'standalone'
{
  return value === 'standalone' ? 'standalone' : 'article';
}

function parseHeadingsJson(raw: string): TocHeading[]
{
  try
  {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed))
    {
      return [];
    }

    const headings: TocHeading[] = [];
    for (const item of parsed)
    {
      if (typeof item === 'object' && item !== null)
      {
        const record = item as Record<string, unknown>;
        if (typeof record.id === 'string' && typeof record.text === 'string')
        {
          headings.push({
            id: record.id,
            text: record.text,
            depth: asNumber(record.depth, 2),
          });
        }
      }
    }
    return headings;
  }
  catch
  {
    return [];
  }
}

function mapCollectionSummary(row: Row): CollectionSummary
{
  return {
    id: asString(row.id),
    title: asString(row.title),
    icon: asString(row.icon),
    tag: asString(row.tag),
    description: asString(row.description),
    category: asString(row.category, 'General').trim() || 'General',
    subcategory: asString(row.subcategory, ''),
    sortOrder: asNumber(row.sort_order),
    configHash: asString(row.config_hash),
    updatedAt: asString(row.updated_at),
    docCount: asNumber(row.doc_count),
    firstSlug: asNullableString(row.first_slug),
  };
}

function mapDocRecord(row: Row): DocRecord
{
  return {
    id: asString(row.id),
    collectionId: asString(row.collection_id),
    slug: asString(row.slug),
    docOrder: asNumber(row.doc_order),
    chapterLabel: asString(row.chapter_label),
    title: asString(row.title),
    tag: asString(row.tag),
    mode: asDocMode(row.mode),
    canonicalHtml: asString(row.canonical_html),
    headings: parseHeadingsJson(asString(row.headings_json, '[]')),
    plainText: asString(row.plain_text),
    searchAscii: asString(row.search_ascii),
    sourceRelPath: asString(row.source_rel_path),
    contentHash: asString(row.content_hash),
    asciiPendingCount: asNumber(row.ascii_pending_count),
    brokenFenceCount: asNumber(row.broken_fence_count),
    prevSlug: asNullableString(row.prev_slug),
    nextSlug: asNullableString(row.next_slug),
    updatedAt: asString(row.updated_at),
  };
}

function mapDocListItem(row: Row): DocListItem
{
  return {
    id: asString(row.id),
    collectionId: asString(row.collection_id),
    slug: asString(row.slug),
    docOrder: asNumber(row.doc_order),
    chapterLabel: asString(row.chapter_label),
    title: asString(row.title),
    tag: asString(row.tag),
    mode: asDocMode(row.mode),
    prevSlug: asNullableString(row.prev_slug),
    nextSlug: asNullableString(row.next_slug),
    updatedAt: asString(row.updated_at),
  };
}

function buildSearchSnippet(plainText: string, foldedTokens: string[]): string
{
  const collapsed = plainText.replace(/\s+/g, ' ').trim();
  if (collapsed.length === 0)
  {
    return '';
  }

  const words = collapsed.split(' ');
  let matchIndex = -1;

  if (foldedTokens.length > 0)
  {
    for (let i = 0; i < words.length; i += 1)
    {
      const foldedWord = normalizeVietnameseSearchText(words[i]);
      if (foldedTokens.some((token) => foldedWord.includes(token)))
      {
        matchIndex = i;
        break;
      }
    }
  }

  const start = matchIndex >= 0 ? Math.max(0, matchIndex - 8) : 0;
  const end = matchIndex >= 0 ? Math.min(words.length, matchIndex + 22) : Math.min(words.length, 28);
  const excerpt = words.slice(start, end).join(' ');
  const clipped = excerpt.length > 220 ? `${excerpt.slice(0, 217).trimEnd()}...` : excerpt;
  const prefix = start > 0 ? '... ' : '';
  const suffix = end < words.length && !clipped.endsWith('...') ? ' ...' : '';

  return `${prefix}${clipped}${suffix}`;
}

export async function listCollections(client: Client): Promise<CollectionSummary[]>
{
  const result = await client.execute(`
    SELECT
      c.id,
      c.title,
      c.icon,
      c.tag,
      c.description,
      c.category,
      c.subcategory,
      c.sort_order,
      c.config_hash,
      c.updated_at,
      COUNT(d.id) AS doc_count,
      (
        SELECT d2.slug
        FROM docs d2
        WHERE d2.collection_id = c.id
        ORDER BY d2.doc_order ASC, d2.slug ASC
        LIMIT 1
      ) AS first_slug
    FROM collections c
    LEFT JOIN docs d ON d.collection_id = c.id
    GROUP BY c.id
    ORDER BY c.sort_order ASC, c.id ASC
  `);

  return result.rows.map(mapCollectionSummary);
}

export async function getCollectionById(
  client: Client,
  collectionId: string,
): Promise<CollectionSummary | null>
{
  const result = await client.execute({
    sql: `
      SELECT
        c.id,
        c.title,
        c.icon,
        c.tag,
        c.description,
        c.category,
        c.subcategory,
        c.sort_order,
        c.config_hash,
        c.updated_at,
        COUNT(d.id) AS doc_count,
        (
          SELECT d2.slug
          FROM docs d2
          WHERE d2.collection_id = c.id
          ORDER BY d2.doc_order ASC, d2.slug ASC
          LIMIT 1
        ) AS first_slug
      FROM collections c
      LEFT JOIN docs d ON d.collection_id = c.id
      WHERE c.id = ?
      GROUP BY c.id
      LIMIT 1
    `,
    args: [collectionId],
  });

  if (result.rows.length === 0)
  {
    return null;
  }

  return mapCollectionSummary(result.rows[0]);
}

export async function listDocsByCollection(
  client: Client,
  collectionId: string,
): Promise<DocListItem[]>
{
  const result = await client.execute({
    sql: `
      SELECT
        id,
        collection_id,
        slug,
        doc_order,
        chapter_label,
        title,
        tag,
        mode,
        prev_slug,
        next_slug,
        updated_at
      FROM docs
      WHERE collection_id = ?
      ORDER BY doc_order ASC, slug ASC
    `,
    args: [collectionId],
  });

  return result.rows.map(mapDocListItem);
}

export async function getDocBySlug(
  client: Client,
  collectionId: string,
  slug: string,
): Promise<DocRecord | null>
{
  const result = await client.execute({
    sql: `
      SELECT
        id,
        collection_id,
        slug,
        doc_order,
        chapter_label,
        title,
        tag,
        mode,
        canonical_html,
        headings_json,
        plain_text,
        search_ascii,
        source_rel_path,
        content_hash,
        ascii_pending_count,
        broken_fence_count,
        prev_slug,
        next_slug,
        updated_at
      FROM docs
      WHERE collection_id = ? AND slug = ?
      LIMIT 1
    `,
    args: [collectionId, slug],
  });

  if (result.rows.length === 0)
  {
    return null;
  }

  return mapDocRecord(result.rows[0]);
}

export async function getAllHashes(client: Client): Promise<{
  collections: Record<string, string>;
  docs: Record<string, string>;
}>
{
  const [collectionsRes, docsRes] = await Promise.all([
    client.execute('SELECT id, config_hash FROM collections'),
    client.execute('SELECT id, content_hash FROM docs'),
  ]);

  const collections: Record<string, string> = {};
  for (const row of collectionsRes.rows)
  {
    collections[asString(row.id)] = asString(row.config_hash);
  }

  const docs: Record<string, string> = {};
  for (const row of docsRes.rows)
  {
    docs[asString(row.id)] = asString(row.content_hash);
  }

  return { collections, docs };
}

export async function applySyncBatch(
  client: Client,
  batch: SyncBatchInput,
): Promise<SyncBatchResult>
{
  const startedAt = Date.now();
  const tx = await client.transaction('write');
  let upserted = 0;
  let deleted = 0;

  try
  {
    for (const collection of batch.collections)
    {
      const category = collection.category?.trim() || 'General';
      const subcategory = collection.subcategory?.trim() ?? '';
      await tx.execute({
        sql: `
          INSERT INTO collections (
            id, title, icon, tag, description, category, subcategory, sort_order, config_hash, updated_at
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            title = excluded.title,
            icon = excluded.icon,
            tag = excluded.tag,
            description = excluded.description,
            category = excluded.category,
            subcategory = excluded.subcategory,
            sort_order = excluded.sort_order,
            config_hash = excluded.config_hash,
            updated_at = excluded.updated_at
        `,
        args: [
          collection.id,
          collection.title,
          collection.icon,
          collection.tag,
          collection.description,
          category,
          subcategory,
          collection.sortOrder,
          collection.configHash,
          collection.updatedAt,
        ],
      });
    }

    for (const docId of batch.deleteDocIds)
    {
      await tx.execute({
        sql: 'DELETE FROM docs_fts WHERE doc_id = ?',
        args: [docId],
      });
      const res = await tx.execute({
        sql: 'DELETE FROM docs WHERE id = ?',
        args: [docId],
      });
      deleted += res.rowsAffected;
    }

    for (const collectionId of batch.deleteCollectionIds ?? [])
    {
      await tx.execute({
        sql: 'DELETE FROM docs_fts WHERE collection_id = ?',
        args: [collectionId],
      });
      const res = await tx.execute({
        sql: 'DELETE FROM docs WHERE collection_id = ?',
        args: [collectionId],
      });
      deleted += res.rowsAffected;
      await tx.execute({
        sql: 'DELETE FROM collections WHERE id = ?',
        args: [collectionId],
      });
    }

    for (const doc of batch.upsertDocs)
    {
      const headingsJson = JSON.stringify(doc.headings);
      await tx.execute({
        sql: `
          INSERT INTO docs (
            id, collection_id, slug, doc_order, chapter_label, title, tag, mode,
            canonical_html, headings_json, plain_text, search_ascii,
            source_rel_path, content_hash, ascii_pending_count, broken_fence_count,
            prev_slug, next_slug, updated_at
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            collection_id = excluded.collection_id,
            slug = excluded.slug,
            doc_order = excluded.doc_order,
            chapter_label = excluded.chapter_label,
            title = excluded.title,
            tag = excluded.tag,
            mode = excluded.mode,
            canonical_html = excluded.canonical_html,
            headings_json = excluded.headings_json,
            plain_text = excluded.plain_text,
            search_ascii = excluded.search_ascii,
            source_rel_path = excluded.source_rel_path,
            content_hash = excluded.content_hash,
            ascii_pending_count = excluded.ascii_pending_count,
            broken_fence_count = excluded.broken_fence_count,
            prev_slug = excluded.prev_slug,
            next_slug = excluded.next_slug,
            updated_at = excluded.updated_at
        `,
        args: [
          doc.id,
          doc.collectionId,
          doc.slug,
          doc.docOrder,
          doc.chapterLabel,
          doc.title,
          doc.tag,
          doc.mode,
          doc.canonicalHtml,
          headingsJson,
          doc.plainText,
          doc.searchAscii,
          doc.sourceRelPath,
          doc.contentHash,
          doc.asciiPendingCount,
          doc.brokenFenceCount,
          doc.prevSlug,
          doc.nextSlug,
          doc.updatedAt,
        ],
      });

      await tx.execute({
        sql: 'DELETE FROM docs_fts WHERE doc_id = ?',
        args: [doc.id],
      });
      await tx.execute({
        sql: `
          INSERT INTO docs_fts (doc_id, collection_id, title, plain_text, search_ascii)
          VALUES (?, ?, ?, ?, ?)
        `,
        args: [doc.id, doc.collectionId, doc.title, doc.plainText, doc.searchAscii],
      });

      upserted += 1;
    }

    await tx.execute({
      sql: `
        INSERT INTO sync_meta (key, value) VALUES (?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value
      `,
      args: ['schema_version', '1'],
    });
    await tx.execute({
      sql: `
        INSERT INTO sync_meta (key, value) VALUES (?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value
      `,
      args: ['last_sync_at', batch.syncTimestamp],
    });

    await tx.commit();
    return {
      upserted,
      deleted,
      durationMs: Date.now() - startedAt,
    };
  }
  catch (err)
  {
    await tx.rollback().catch(() => undefined);
    throw err;
  }
}

export async function searchDocs(
  client: Client,
  options: {
    query: string;
    collectionId?: string;
    limit?: number;
  },
): Promise<SearchResultItem[]>
{
  const foldedQuery = normalizeVietnameseSearchText(options.query);
  const ftsQuery = sanitizeFtsQuery(foldedQuery);
  if (ftsQuery.length === 0)
  {
    return [];
  }

  const foldedTokens = extractSearchTokens(foldedQuery);
  const rawLimit = options.limit ?? 20;
  const limit = Math.max(1, Math.min(100, Math.floor(rawLimit)));
  const collectionFilter = options.collectionId?.trim();

  const hasCollectionFilter = Boolean(collectionFilter && collectionFilter.length > 0);
  const sql = hasCollectionFilter
    ? `
      SELECT
        d.id AS doc_id,
        d.collection_id,
        c.tag AS collection_tag,
        d.slug,
        d.title,
        d.mode,
        d.plain_text,
        bm25(docs_fts, 0.0, 0.0, 10.0, 2.0, 1.5) AS rank
      FROM docs_fts
      INNER JOIN docs d ON d.id = docs_fts.doc_id
      INNER JOIN collections c ON c.id = d.collection_id
      WHERE docs_fts MATCH ? AND docs_fts.collection_id = ?
      ORDER BY rank ASC, d.doc_order ASC
      LIMIT ?
    `
    : `
      SELECT
        d.id AS doc_id,
        d.collection_id,
        c.tag AS collection_tag,
        d.slug,
        d.title,
        d.mode,
        d.plain_text,
        bm25(docs_fts, 0.0, 0.0, 10.0, 2.0, 1.5) AS rank
      FROM docs_fts
      INNER JOIN docs d ON d.id = docs_fts.doc_id
      INNER JOIN collections c ON c.id = d.collection_id
      WHERE docs_fts MATCH ?
      ORDER BY rank ASC, d.doc_order ASC
      LIMIT ?
    `;

  const args = hasCollectionFilter && collectionFilter
    ? [ftsQuery, collectionFilter, limit]
    : [ftsQuery, limit];

  const result = await client.execute({ sql, args });

  return result.rows.map((row) =>
  {
    const collectionId = asString(row.collection_id);
    const slug = asString(row.slug);
    const mode = asDocMode(row.mode);
    const url = mode === 'standalone'
      ? `/standalone/${collectionId}/${slug}`
      : `/${collectionId}/${slug}/`;

    return {
      docId: asString(row.doc_id),
      collectionId,
      collectionTag: asString(row.collection_tag),
      slug,
      title: asString(row.title),
      snippet: buildSearchSnippet(asString(row.plain_text), foldedTokens),
      url,
    };
  });
}

export async function getHealthStats(client: Client): Promise<HealthStats>
{
  const [collectionsRes, docsRes, metaRes] = await Promise.all([
    client.execute('SELECT COUNT(*) AS cnt FROM collections'),
    client.execute('SELECT COUNT(*) AS cnt FROM docs'),
    client.execute("SELECT key, value FROM sync_meta WHERE key IN ('schema_version', 'last_sync_at')"),
  ]);

  let schemaVersion = 1;
  let lastSyncAt: string | null = null;

  for (const row of metaRes.rows)
  {
    const key = asString(row.key);
    const value = asString(row.value);
    if (key === 'schema_version')
    {
      const parsed = Number.parseInt(value, 10);
      if (Number.isFinite(parsed))
      {
        schemaVersion = parsed;
      }
    }
    else if (key === 'last_sync_at')
    {
      lastSyncAt = value.length > 0 ? value : null;
    }
  }

  return {
    schemaVersion,
    totalCollections: asNumber(collectionsRes.rows[0]?.cnt, 0),
    totalDocs: asNumber(docsRes.rows[0]?.cnt, 0),
    lastSyncAt,
  };
}

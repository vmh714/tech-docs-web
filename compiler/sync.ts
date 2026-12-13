import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { createDbClient } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';
import {
  type CollectionRecord,
  type DocRecord,
  applySyncBatch,
  getAllHashes,
} from '../db/repository.js';
import {
  type DocLookupEntry,
  buildDocLookupMap,
  compileHtmlSource,
  compileMarkdown,
} from './markdown.js';
import { normalizeMarkdown } from './normalizer.js';
import { type ScannedFile, scanVault } from './scanner.js';
import {
  type CollectionPayload,
  type DocPayload,
  type SourcesConfig,
  type SyncBatchPayload,
  SyncBatchPayloadSchema,
} from './schemas.js';
import { type ValidationReport, validateCompiledBatch } from './validator.js';

const SYNC_CHUNK_SIZE = 20;

export interface CompileVaultOptions
{
  collectionId?: string;
  diagramsDir?: string;
  strict?: boolean;
}

export interface CompileVaultResult
{
  collections: CollectionPayload[];
  docs: DocPayload[];
  validation: ValidationReport;
}

export interface SyncLocalOptions
{
  full?: boolean;
  collectionId?: string;
  dbUrl?: string;
  authToken?: string;
}

export interface SyncRemoteOptions
{
  targetUrl: string;
  apiKey: string;
  full?: boolean;
  collectionId?: string;
}

export interface SyncSummary
{
  upserted: number;
  deleted: number;
  skipped: number;
  chunks: number;
  durationMs: number;
}

interface RemoteHashesResponse
{
  collections: Record<string, string>;
  docs: Record<string, string>;
}

function computeDocContentHash(doc: Omit<DocPayload, 'contentHash'>): string
{
  return createHash('sha256')
    .update(JSON.stringify({
      id: doc.id,
      collectionId: doc.collectionId,
      slug: doc.slug,
      docOrder: doc.docOrder,
      chapterLabel: doc.chapterLabel,
      title: doc.title,
      tag: doc.tag,
      mode: doc.mode,
      canonicalHtml: doc.canonicalHtml,
      headings: doc.headings,
      sourceRelPath: doc.sourceRelPath,
      brokenFenceCount: doc.brokenFenceCount,
      prevSlug: doc.prevSlug,
      nextSlug: doc.nextSlug,
    }))
    .digest('hex');
}

function detectFileMode(file: ScannedFile, rawContent: string): DocPayload['mode']
{
  if (file.mode === 'article')
  {
    return 'article';
  }
  return /<script\b/i.test(rawContent) ? 'standalone' : 'article';
}

/**
 * Scans the configured Obsidian Vault, compiles all Markdown & HTML documents into
 * Canonical HTML payloads, and validates the resulting batch against the Contract Gate.
 */
export async function compileAllFromVault(
  config: SourcesConfig,
  options: CompileVaultOptions = {}
): Promise<CompileVaultResult>
{
  const scan = scanVault(config);

  if (options.collectionId && !scan.collections.some((c) => c.id === options.collectionId))
  {
    throw new Error(`Collection "${options.collectionId}" was not found in scanned vault`);
  }

  const rawByAbsPath = new Map<string, string>();
  const lookupEntries: Array<{
    collectionId: string;
    slug: string;
    mode: DocPayload['mode'];
    filename: string;
    sourceRelPath: string;
  }> = [];

  for (const doc of scan.docs)
  {
    const raw = fs.readFileSync(doc.absPath, 'utf-8');
    rawByAbsPath.set(doc.absPath, raw);
    lookupEntries.push({
      collectionId: doc.collectionId,
      slug: doc.slug,
      mode: detectFileMode(doc, raw),
      filename: doc.filename,
      sourceRelPath: doc.sourceRelPath,
    });
  }

  const docLookupMap: Map<string, DocLookupEntry> = buildDocLookupMap(lookupEntries);

  const targetCollections = options.collectionId
    ? scan.collections.filter((c) => c.id === options.collectionId)
    : scan.collections;

  const targetScannedDocs = options.collectionId
    ? scan.docs.filter((d) => d.collectionId === options.collectionId)
    : scan.docs;

  const collections: CollectionPayload[] = targetCollections.map((c) => ({
    id: c.id,
    title: c.title,
    icon: c.icon,
    tag: c.tag,
    description: c.description,
    category: c.category,
    subcategory: c.subcategory,
    sortOrder: c.sortOrder,
    configHash: c.configHash,
  }));

  const docsByCollection = new Map<string, ScannedFile[]>();
  for (const doc of targetScannedDocs)
  {
    const list = docsByCollection.get(doc.collectionId) ?? [];
    list.push(doc);
    docsByCollection.set(doc.collectionId, list);
  }

  const prevNextByDocKey = new Map<string, { prevSlug: string | null; nextSlug: string | null }>();
  for (const [, list] of docsByCollection)
  {
    list.sort((a, b) => a.docOrder - b.docOrder || a.slug.localeCompare(b.slug));
    for (let i = 0; i < list.length; i += 1)
    {
      const key = `${list[i].collectionId}/${list[i].slug}`;
      prevNextByDocKey.set(key, {
        prevSlug: i > 0 ? list[i - 1].slug : null,
        nextSlug: i < list.length - 1 ? list[i + 1].slug : null,
      });
    }
  }

  const docs: DocPayload[] = [];

  for (const file of targetScannedDocs)
  {
    const rawContent = rawByAbsPath.get(file.absPath) ?? fs.readFileSync(file.absPath, 'utf-8');
    const docId = `${file.collectionId}/${file.slug}`;
    const links = prevNextByDocKey.get(docId) ?? { prevSlug: null, nextSlug: null };

    if (file.mode === 'article')
    {
      const normalized = normalizeMarkdown(rawContent, file.filename);
      const compiled = await compileMarkdown(normalized.markdown, {
        collectionId: file.collectionId,
        filename: file.filename,
        docLookupMap,
        diagramsDir: options.diagramsDir,
        normalizedTitle: normalized.title,
      });

      const baseDoc: Omit<DocPayload, 'contentHash'> = {
        id: docId,
        collectionId: file.collectionId,
        slug: file.slug,
        docOrder: file.docOrder,
        chapterLabel: file.chapterLabel,
        title: compiled.title,
        tag: file.tag,
        mode: 'article',
        canonicalHtml: compiled.canonicalHtml,
        headings: compiled.headings,
        plainText: compiled.plainText,
        searchAscii: compiled.searchAscii,
        sourceRelPath: file.sourceRelPath,
        asciiPendingCount: compiled.asciiPendingCount,
        brokenFenceCount: normalized.brokenFenceCount,
        prevSlug: links.prevSlug,
        nextSlug: links.nextSlug,
      };

      docs.push({
        ...baseDoc,
        contentHash: computeDocContentHash(baseDoc),
      });
    }
    else
    {
      const compiledHtml = compileHtmlSource(rawContent, file.filename, file.tag);
      const baseDoc: Omit<DocPayload, 'contentHash'> = {
        id: docId,
        collectionId: file.collectionId,
        slug: file.slug,
        docOrder: file.docOrder,
        chapterLabel: file.chapterLabel,
        title: compiledHtml.title,
        tag: compiledHtml.tag,
        mode: compiledHtml.mode,
        canonicalHtml: compiledHtml.canonicalHtml,
        headings: compiledHtml.headings,
        plainText: compiledHtml.plainText,
        searchAscii: compiledHtml.searchAscii,
        sourceRelPath: file.sourceRelPath,
        asciiPendingCount: 0,
        brokenFenceCount: 0,
        prevSlug: links.prevSlug,
        nextSlug: links.nextSlug,
      };

      docs.push({
        ...baseDoc,
        contentHash: computeDocContentHash(baseDoc),
      });
    }
  }

  const validation = validateCompiledBatch(collections, docs, { strict: options.strict });

  return {
    collections,
    docs,
    validation,
  };
}

function computeDelta(
  result: CompileVaultResult,
  existing: RemoteHashesResponse,
  options: { full?: boolean; collectionId?: string }
): {
  collectionsToUpsert: CollectionPayload[];
  upsertDocs: DocPayload[];
  deleteDocIds: string[];
  deleteCollectionIds: string[];
  skipped: number;
}
{
  const currentDocIds = new Set(result.docs.map((d) => d.id));
  const currentCollectionIds = new Set(result.collections.map((c) => c.id));

  const collectionsToUpsert = options.full
    ? result.collections
    : result.collections.filter((c) => existing.collections[c.id] !== c.configHash);

  const upsertDocs = options.full
    ? result.docs
    : result.docs.filter((d) => existing.docs[d.id] !== d.contentHash);

  const deleteDocIds = Object.keys(existing.docs).filter((docId) =>
  {
    if (options.collectionId && !docId.startsWith(`${options.collectionId}/`))
    {
      return false;
    }
    return !currentDocIds.has(docId);
  });

  const deleteCollectionIds = options.collectionId
    ? []
    : Object.keys(existing.collections).filter((colId) => !currentCollectionIds.has(colId));

  const skipped = result.docs.length - upsertDocs.length;

  return {
    collectionsToUpsert,
    upsertDocs,
    deleteDocIds,
    deleteCollectionIds,
    skipped,
  };
}

function chunkArray<T>(items: readonly T[], size: number): T[][]
{
  if (items.length === 0)
  {
    return [];
  }

  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size)
  {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

function toCollectionRecord(col: CollectionPayload, updatedAt: string): CollectionRecord
{
  return {
    id: col.id,
    title: col.title,
    icon: col.icon,
    tag: col.tag,
    description: col.description,
    category: col.category,
    subcategory: col.subcategory,
    sortOrder: col.sortOrder,
    configHash: col.configHash,
    updatedAt,
  };
}

function toDocRecord(doc: DocPayload, updatedAt: string): DocRecord
{
  return {
    id: doc.id,
    collectionId: doc.collectionId,
    slug: doc.slug,
    docOrder: doc.docOrder,
    chapterLabel: doc.chapterLabel,
    title: doc.title,
    tag: doc.tag,
    mode: doc.mode,
    canonicalHtml: doc.canonicalHtml,
    headings: doc.headings.map((h) => ({
      id: h.id,
      text: h.text,
      depth: h.level,
    })),
    plainText: doc.plainText,
    searchAscii: doc.searchAscii,
    sourceRelPath: doc.sourceRelPath,
    contentHash: doc.contentHash,
    asciiPendingCount: doc.asciiPendingCount,
    brokenFenceCount: doc.brokenFenceCount,
    prevSlug: doc.prevSlug,
    nextSlug: doc.nextSlug,
    updatedAt,
  };
}

/**
 * Syncs compiled collections and documents directly to local SQLite / Turso DB in chunks of 20.
 */
export async function syncToLocalDb(
  result: CompileVaultResult,
  options: SyncLocalOptions = {}
): Promise<SyncSummary>
{
  const startedAt = Date.now();
  const client = createDbClient(options.dbUrl, options.authToken);

  try
  {
    await runMigrations(client);
    const existing = await getAllHashes(client);
    const delta = computeDelta(result, existing, {
      full: options.full,
      collectionId: options.collectionId,
    });

    const hasChanges =
      delta.collectionsToUpsert.length > 0 ||
      delta.upsertDocs.length > 0 ||
      delta.deleteDocIds.length > 0 ||
      delta.deleteCollectionIds.length > 0;

    if (!hasChanges)
    {
      return {
        upserted: 0,
        deleted: 0,
        skipped: delta.skipped,
        chunks: 0,
        durationMs: Date.now() - startedAt,
      };
    }

    const syncTimestamp = new Date().toISOString();
    const docChunks = chunkArray(delta.upsertDocs, SYNC_CHUNK_SIZE);
    const batches = docChunks.length > 0 ? docChunks : [[]];

    let totalUpserted = 0;
    let totalDeleted = 0;

    for (let i = 0; i < batches.length; i += 1)
    {
      const isFirst = i === 0;
      const chunkRes = await applySyncBatch(client, {
        collections: isFirst
          ? delta.collectionsToUpsert.map((c) => toCollectionRecord(c, syncTimestamp))
          : [],
        upsertDocs: batches[i].map((d) => toDocRecord(d, syncTimestamp)),
        deleteDocIds: isFirst ? delta.deleteDocIds : [],
        deleteCollectionIds: isFirst ? delta.deleteCollectionIds : [],
        syncTimestamp,
      });

      totalUpserted += chunkRes.upserted;
      totalDeleted += chunkRes.deleted;
    }

    return {
      upserted: totalUpserted,
      deleted: totalDeleted,
      skipped: delta.skipped,
      chunks: batches.length,
      durationMs: Date.now() - startedAt,
    };
  }
  finally
  {
    client.close();
  }
}

/**
 * Syncs compiled collections and documents via remote HTTP Sync API
 * (`GET /api/sync/hashes` + chunked `POST /api/sync/batch` max 20 docs/request).
 */
export async function syncToRemoteApi(
  result: CompileVaultResult,
  options: SyncRemoteOptions
): Promise<SyncSummary>
{
  const startedAt = Date.now();
  const baseUrl = options.targetUrl.replace(/\/+$/, '');
  const authHeader = `Bearer ${options.apiKey}`;

  const hashesRes = await fetch(`${baseUrl}/api/sync/hashes`, {
    method: 'GET',
    headers: {
      Authorization: authHeader,
    },
  });

  if (!hashesRes.ok)
  {
    const errText = await hashesRes.text().catch(() => '');
    throw new Error(`GET /api/sync/hashes failed (${hashesRes.status}): ${errText}`);
  }

  const existing = (await hashesRes.json()) as RemoteHashesResponse;
  const delta = computeDelta(result, existing, {
    full: options.full,
    collectionId: options.collectionId,
  });

  const hasChanges =
    delta.collectionsToUpsert.length > 0 ||
    delta.upsertDocs.length > 0 ||
    delta.deleteDocIds.length > 0 ||
    delta.deleteCollectionIds.length > 0;

  if (!hasChanges)
  {
    return {
      upserted: 0,
      deleted: 0,
      skipped: delta.skipped,
      chunks: 0,
      durationMs: Date.now() - startedAt,
    };
  }

  const syncTimestamp = new Date().toISOString();
  const docChunks = chunkArray(delta.upsertDocs, SYNC_CHUNK_SIZE);
  const batches = docChunks.length > 0 ? docChunks : [[]];

  let totalUpserted = 0;
  let totalDeleted = 0;

  for (let i = 0; i < batches.length; i += 1)
  {
    const isFirst = i === 0;
    const payload: SyncBatchPayload = SyncBatchPayloadSchema.parse({
      collections: isFirst ? delta.collectionsToUpsert : [],
      upsertDocs: batches[i],
      deleteDocIds: isFirst ? delta.deleteDocIds : [],
      deleteCollectionIds: isFirst ? delta.deleteCollectionIds : [],
      syncTimestamp,
    });

    const batchRes = await fetch(`${baseUrl}/api/sync/batch`, {
      method: 'POST',
      headers: {
        Authorization: authHeader,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    if (!batchRes.ok)
    {
      const errText = await batchRes.text().catch(() => '');
      throw new Error(`POST /api/sync/batch (chunk ${i + 1}/${batches.length}) failed (${batchRes.status}): ${errText}`);
    }

    const body = (await batchRes.json()) as { upserted?: number; deleted?: number };
    totalUpserted += body.upserted ?? payload.upsertDocs.length;
    totalDeleted += body.deleted ?? 0;
  }

  return {
    upserted: totalUpserted,
    deleted: totalDeleted,
    skipped: delta.skipped,
    chunks: batches.length,
    durationMs: Date.now() - startedAt,
  };
}

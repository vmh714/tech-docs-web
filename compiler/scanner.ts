import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  type CollectionSource,
  type DocPayload,
  type SortMode,
  type SourcesConfig,
  SourcesConfigSchema,
  type SubCollectionMeta,
  SubCollectionMetaSchema,
} from './schemas';

const IGNORED_NAMES = new Set([
  '.git',
  '.obsidian',
  '.vscode',
  'node_modules',
  '__pycache__',
  '_archive',
]);

const SUPPORTED_EXTENSIONS = new Set(['.md', '.html', '.htm']);

export interface WalkedFile
{
  absPath: string;
  realPath: string;
  relPath: string;
  filename: string;
  ext: '.md' | '.html' | '.htm';
}

export interface SortableEntry
{
  filename: string;
  prepend?: boolean;
  relPath?: string;
}

export interface ScannedCollection
{
  id: string;
  title: string;
  icon: string;
  tag: string;
  description: string;
  category: string;
  subcategory: string;
  sort: SortMode;
  sortOrder: number;
  sourceDirRel: string;
  sourceDirAbs: string;
  configHash: string;
}

export interface ScannedFile
{
  collectionId: string;
  slug: string;
  docOrder: number;
  chapterLabel: string;
  tag: string;
  mode: DocPayload['mode'];
  filename: string;
  absPath: string;
  realPath: string;
  sourceRelPath: string;
  prepend: boolean;
}

export interface ScanVaultResult
{
  collections: ScannedCollection[];
  docs: ScannedFile[];
}

interface PendingCollectionDoc
{
  filename: string;
  absPath: string;
  realPath: string;
  relPath: string;
  ext: '.md' | '.html' | '.htm';
  tag: string;
  prepend: boolean;
  explicitSlug?: string;
}

function toPosixPath(value: string): string
{
  return value.replace(/\\/g, '/');
}

function normalizeRealKey(realPath: string): string
{
  return process.platform === 'win32' ? realPath.toLowerCase() : realPath;
}

function stripVietnameseDiacritics(input: string): string
{
  return input
    .normalize('NFC')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .normalize('NFD')
    .replace(/\p{Mn}/gu, '');
}

function getFileStem(filename: string): string
{
  const parsed = path.parse(filename);
  return parsed.name || filename;
}

function computeCollectionConfigHash(input: {
  id: string;
  title: string;
  icon: string;
  tag: string;
  description: string;
  category: string;
  subcategory: string;
  sortOrder: number;
  sort: SortMode;
}): string
{
  return createHash('sha256')
    .update(JSON.stringify(input))
    .digest('hex');
}

function slugifyCollectionId(folderName: string): string
{
  const ascii = stripVietnameseDiacritics(folderName)
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/_{2,}/g, '_')
    .replace(/^_+|_+$/g, '');

  return ascii.length > 0 ? ascii : 'sub_collection';
}

function formatFolderTitle(folderName: string): string
{
  return folderName
    .replace(/[_\-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isPinnedFilename(filename: string): boolean
{
  const stem = getFileStem(filename).toLowerCase();
  return stem === 'index' || stem === 'learn_summary';
}

interface NumericSortKey
{
  num: number;
  suffix: string;
}

function extractNumericSortKey(filename: string, mode: 'chapter' | 'numeric'): NumericSortKey | null
{
  const stem = getFileStem(filename);

  const chapterMatch = /^ch(\d+)(?:[._\-]?([a-z]))?(?:[._\-\s]|$)/i.exec(stem);
  const numericMatch = /^(\d+(?:\.\d+)?)([a-z])?(?:[._\-\s]|$)/i.exec(stem);

  const primary = mode === 'chapter' ? (chapterMatch ?? numericMatch) : (numericMatch ?? chapterMatch);
  if (!primary)
  {
    return null;
  }

  const parsedNum = Number.parseFloat(primary[1]);
  if (Number.isNaN(parsedNum))
  {
    return null;
  }

  return {
    num: parsedNum,
    suffix: (primary[2] ?? '').toLowerCase(),
  };
}

function compareStringsCaseInsensitive(a: string, b: string): number
{
  const lowerA = a.toLowerCase();
  const lowerB = b.toLowerCase();
  if (lowerA < lowerB)
  {
    return -1;
  }
  if (lowerA > lowerB)
  {
    return 1;
  }
  return a.localeCompare(b);
}

/**
 * Loads and validates `sources.config.json` against `SourcesConfigSchema`.
 */
export function loadSourcesConfig(configPath?: string): SourcesConfig
{
  const resolvedPath = configPath
    ? path.resolve(configPath)
    : path.resolve(process.cwd(), 'sources.config.json');

  if (!fs.existsSync(resolvedPath))
  {
    throw new Error(`Sources config file not found: ${resolvedPath}`);
  }

  const rawText = fs.readFileSync(resolvedPath, 'utf-8');
  const parsed: unknown = JSON.parse(rawText);
  return SourcesConfigSchema.parse(parsed);
}

/**
 * Converts a filename stem into a deterministic URL-safe slug matching `^[a-z0-9_\-]+$`.
 */
export function slugifyFileStem(filename: string): string
{
  const stem = getFileStem(path.basename(filename));
  const ascii = stripVietnameseDiacritics(stem)
    .toLowerCase()
    .replace(/[^a-z0-9_\-]+/g, '_')
    .replace(/_{2,}/g, '_')
    .replace(/^_+|_+$/g, '');

  if (ascii.length === 0 || !/^[a-z0-9_\-]+$/.test(ascii))
  {
    return 'doc';
  }

  return ascii;
}

/**
 * Extracts a short display label for a chapter/lesson from its filename,
 * falling back to the zero-padded `order`.
 */
export function extractChapterLabel(filename: string, order: number): string
{
  const stem = getFileStem(path.basename(filename));

  const chapterMatch = /^ch(\d+)/i.exec(stem);
  if (chapterMatch)
  {
    return `Ch${chapterMatch[1].padStart(2, '0')}`;
  }

  const numericMatch = /^(\d+(?:\.\d+)?)([a-z])?(?:[._\-\s]|$)/i.exec(stem);
  if (numericMatch)
  {
    const rawNum = numericMatch[1];
    const suffix = numericMatch[2] ? numericMatch[2].toLowerCase() : '';
    if (!rawNum.includes('.') && rawNum.length === 1)
    {
      return `${rawNum.padStart(2, '0')}${suffix}`;
    }
    return `${rawNum}${suffix}`;
  }

  return String(Math.max(0, order)).padStart(2, '0');
}

/**
 * Sorts scanned document entries deterministically according to `mode`,
 * pinning `prepend: true`, `index.*`, and `learn_summary.*` first.
 */
export function sortScannedEntries<T extends SortableEntry>(entries: readonly T[], mode: SortMode): T[]
{
  return [...entries].sort((a, b) =>
  {
    const aExplicitPrepend = a.prepend === true;
    const bExplicitPrepend = b.prepend === true;
    const aPinned = aExplicitPrepend || isPinnedFilename(a.filename);
    const bPinned = bExplicitPrepend || isPinnedFilename(b.filename);

    if (aPinned !== bPinned)
    {
      return aPinned ? -1 : 1;
    }

    if (aPinned && bPinned)
    {
      if (aExplicitPrepend !== bExplicitPrepend)
      {
        return aExplicitPrepend ? -1 : 1;
      }
      const byName = compareStringsCaseInsensitive(a.filename, b.filename);
      if (byName !== 0)
      {
        return byName;
      }
      return compareStringsCaseInsensitive(a.relPath ?? '', b.relPath ?? '');
    }

    if (mode !== 'alpha')
    {
      const keyA = extractNumericSortKey(a.filename, mode);
      const keyB = extractNumericSortKey(b.filename, mode);

      if (keyA !== null && keyB === null)
      {
        return -1;
      }
      if (keyA === null && keyB !== null)
      {
        return 1;
      }
      if (keyA !== null && keyB !== null)
      {
        if (keyA.num !== keyB.num)
        {
          return keyA.num - keyB.num;
        }
        if (keyA.suffix !== keyB.suffix)
        {
          return keyA.suffix < keyB.suffix ? -1 : 1;
        }
      }
    }

    const byName = compareStringsCaseInsensitive(a.filename, b.filename);
    if (byName !== 0)
    {
      return byName;
    }
    return compareStringsCaseInsensitive(a.relPath ?? '', b.relPath ?? '');
  });
}

/**
 * Safely walks a directory tree, dereferencing symlinks and Windows NTFS Junctions
 * with `fs.realpathSync` and guarding against cycles using `visitedRealDirs`.
 */
export function walkDirectorySafe(
  rootDir: string,
  recursive: boolean,
  skipFiles: string[] = [],
  skipDirs: string[] = []
): WalkedFile[]
{
  const resolvedRoot = path.resolve(rootDir);
  if (!fs.existsSync(resolvedRoot))
  {
    return [];
  }

  const warnedAccessDirs = new Set<string>();
  const warnIfAccessDenied = (dirPath: string, err: unknown): void =>
  {
    const code = (err as NodeJS.ErrnoException | null | undefined)?.code;
    if ((code === 'EPERM' || code === 'EACCES') && !warnedAccessDirs.has(dirPath))
    {
      warnedAccessDirs.add(dirPath);
      console.warn(`[scanner] Access denied (${code}) reading "${dirPath}". Check permissions or run outside restricted sandbox for external junctions.`);
    }
  };

  let rootReal: string;
  try
  {
    rootReal = fs.realpathSync(resolvedRoot);
    if (!fs.statSync(rootReal).isDirectory())
    {
      return [];
    }
  }
  catch (err)
  {
    warnIfAccessDenied(resolvedRoot, err);
    return [];
  }

  const skipSet = new Set(skipFiles.map((item) => toPosixPath(item)));
  const skipDirSet = new Set(skipDirs.map((item) => toPosixPath(item).replace(/^\/+|\/+$/g, '')));
  const visitedRealDirs = new Set<string>();
  const collected: WalkedFile[] = [];

  const walk = (currentDir: string, currentRel: string): void =>
  {
    let realDir: string;
    try
    {
      realDir = fs.realpathSync(currentDir);
    }
    catch (err)
    {
      warnIfAccessDenied(currentDir, err);
      return;
    }

    const visitKey = normalizeRealKey(realDir);
    if (visitedRealDirs.has(visitKey))
    {
      return;
    }
    visitedRealDirs.add(visitKey);

    let dirEntries: fs.Dirent[];
    try
    {
      dirEntries = fs.readdirSync(currentDir, { withFileTypes: true });
    }
    catch (err)
    {
      warnIfAccessDenied(currentDir, err);
      return;
    }

    dirEntries.sort((a, b) => compareStringsCaseInsensitive(a.name, b.name));

    for (const entry of dirEntries)
    {
      if (entry.name.startsWith('.') || IGNORED_NAMES.has(entry.name))
      {
        continue;
      }

      const entryAbs = path.join(currentDir, entry.name);
      const entryRel = currentRel.length > 0 ? `${currentRel}/${entry.name}` : entry.name;

      let stat: fs.Stats;
      let entryReal: string;
      try
      {
        stat = fs.statSync(entryAbs);
        entryReal = fs.realpathSync(entryAbs);
      }
      catch (err)
      {
        warnIfAccessDenied(currentDir, err);
        continue;
      }

      if (stat.isDirectory())
      {
        if (recursive && !skipDirSet.has(entry.name) && !skipDirSet.has(entryRel))
        {
          walk(entryAbs, entryRel);
        }
        continue;
      }

      if (!stat.isFile())
      {
        continue;
      }

      if (skipSet.has(entry.name) || skipSet.has(entryRel))
      {
        continue;
      }

      const extLower = path.extname(entry.name).toLowerCase();
      if (!SUPPORTED_EXTENSIONS.has(extLower))
      {
        continue;
      }

      collected.push(
      {
        absPath: entryAbs,
        realPath: entryReal,
        relPath: entryRel,
        filename: entry.name,
        ext: extLower as '.md' | '.html' | '.htm',
      });
    }
  };

  walk(resolvedRoot, '');
  return collected;
}

function finalizeCollectionDocs(
  collectionId: string,
  sortMode: SortMode,
  vaultRootAbs: string,
  pendingDocs: PendingCollectionDoc[]
): ScannedFile[]
{
  const sorted = sortScannedEntries(pendingDocs, sortMode);
  const usedSlugs = new Set<string>();
  const result: ScannedFile[] = [];

  for (let index = 0; index < sorted.length; index += 1)
  {
    const item = sorted[index];
    const baseSlug = item.explicitSlug ?? slugifyFileStem(item.filename);
    let slug = baseSlug;
    let suffix = 2;

    while (usedSlugs.has(slug))
    {
      slug = `${baseSlug}_${suffix}`;
      suffix += 1;
    }
    usedSlugs.add(slug);

    const relFromVault = toPosixPath(path.relative(vaultRootAbs, item.absPath));
    const mode: DocPayload['mode'] = item.ext === '.md' ? 'article' : 'standalone';

    result.push(
    {
      collectionId,
      slug,
      docOrder: index,
      chapterLabel: extractChapterLabel(item.filename, index),
      tag: item.tag,
      mode,
      filename: item.filename,
      absPath: item.absPath,
      realPath: item.realPath,
      sourceRelPath: relFromVault,
      prepend: item.prepend,
    });
  }

  return result;
}

function readOptionalSubCollectionMeta(dirAbs: string): SubCollectionMeta
{
  const metaPath = path.join(dirAbs, '_meta.json');
  if (!fs.existsSync(metaPath))
  {
    return {};
  }

  const raw = fs.readFileSync(metaPath, 'utf-8');
  const parsed: unknown = JSON.parse(raw);
  return SubCollectionMetaSchema.parse(parsed);
}

function buildPendingDocsForCollection(
  collection: CollectionSource,
  vaultRootAbs: string
): PendingCollectionDoc[]
{
  const sourceDirAbs = path.resolve(vaultRootAbs, collection.sourceDir);
  const walked = walkDirectorySafe(sourceDirAbs, collection.recursive, collection.skipFiles, collection.skipDirs);

  const byRealPath = new Map<string, PendingCollectionDoc>();

  for (const file of walked)
  {
    byRealPath.set(normalizeRealKey(file.realPath),
    {
      filename: file.filename,
      absPath: file.absPath,
      realPath: file.realPath,
      relPath: file.relPath,
      ext: file.ext,
      tag: collection.tag,
      prepend: false,
    });
  }

  for (const extra of collection.extraFiles ?? [])
  {
    const extraAbs = path.resolve(vaultRootAbs, extra.path);
    if (!fs.existsSync(extraAbs))
    {
      continue;
    }

    let extraStat: fs.Stats;
    let extraReal: string;
    try
    {
      extraStat = fs.statSync(extraAbs);
      extraReal = fs.realpathSync(extraAbs);
    }
    catch
    {
      continue;
    }

    if (!extraStat.isFile())
    {
      continue;
    }

    const extLower = path.extname(extraAbs).toLowerCase();
    if (!SUPPORTED_EXTENSIONS.has(extLower))
    {
      continue;
    }

    byRealPath.set(normalizeRealKey(extraReal),
    {
      filename: path.basename(extraAbs),
      absPath: extraAbs,
      realPath: extraReal,
      relPath: toPosixPath(extra.path),
      ext: extLower as '.md' | '.html' | '.htm',
      tag: extra.tag ?? collection.tag,
      prepend: extra.prepend ?? false,
      explicitSlug: extra.slug,
    });
  }

  return Array.from(byRealPath.values());
}

/**
 * Scans all configured collections and auto-discovered folders in `sources.config.json`.
 */
export function scanVault(config: SourcesConfig): ScanVaultResult
{
  const vaultRootAbs = path.resolve(config.vaultRoot);
  const collections: ScannedCollection[] = [];
  const docs: ScannedFile[] = [];
  const usedCollectionIds = new Set<string>();
  let nextSortOrder = 0;

  for (const col of config.collections)
  {
    usedCollectionIds.add(col.id);
    const sortOrder = nextSortOrder;
    nextSortOrder += 1;

    const sourceDirAbs = path.resolve(vaultRootAbs, col.sourceDir);
    const category = col.category?.trim() || 'General';
    const subcategory = col.subcategory?.trim() ?? '';
    collections.push(
    {
      id: col.id,
      title: col.title,
      icon: col.icon,
      tag: col.tag,
      description: col.description,
      category,
      subcategory,
      sort: col.sort,
      sortOrder,
      sourceDirRel: toPosixPath(col.sourceDir),
      sourceDirAbs,
      configHash: computeCollectionConfigHash(
      {
        id: col.id,
        title: col.title,
        icon: col.icon,
        tag: col.tag,
        description: col.description,
        category,
        subcategory,
        sortOrder,
        sort: col.sort,
      }),
    });

    const pendingDocs = buildPendingDocsForCollection(col, vaultRootAbs);
    docs.push(...finalizeCollectionDocs(col.id, col.sort, vaultRootAbs, pendingDocs));
  }

  if (config.autoDiscover.enabled)
  {
    const autoRootAbs = path.resolve(vaultRootAbs, config.autoDiscover.root);
    if (fs.existsSync(autoRootAbs))
    {
      let autoRootReal: string;
      try
      {
        autoRootReal = fs.realpathSync(autoRootAbs);
      }
      catch
      {
        autoRootReal = '';
      }

      if (autoRootReal.length > 0 && fs.statSync(autoRootReal).isDirectory())
      {
        const topLevelFiles = walkDirectorySafe(autoRootAbs, false, []);
        if (topLevelFiles.length > 0 && !usedCollectionIds.has(config.autoDiscover.defaultCollectionId))
        {
          const defId = config.autoDiscover.defaultCollectionId;
          usedCollectionIds.add(defId);
          const sortOrder = nextSortOrder;
          nextSortOrder += 1;
          const defaultCategory = config.autoDiscover.category?.trim() || 'General';
          const defaultSubcategory = config.autoDiscover.subcategory?.trim() ?? '';

          collections.push(
          {
            id: defId,
            title: config.autoDiscover.title,
            icon: config.autoDiscover.icon,
            tag: config.autoDiscover.tag,
            description: config.autoDiscover.description,
            category: defaultCategory,
            subcategory: defaultSubcategory,
            sort: config.autoDiscover.sort,
            sortOrder,
            sourceDirRel: toPosixPath(config.autoDiscover.root),
            sourceDirAbs: autoRootAbs,
            configHash: computeCollectionConfigHash(
            {
              id: defId,
              title: config.autoDiscover.title,
              icon: config.autoDiscover.icon,
              tag: config.autoDiscover.tag,
              description: config.autoDiscover.description,
              category: defaultCategory,
              subcategory: defaultSubcategory,
              sortOrder,
              sort: config.autoDiscover.sort,
            }),
          });

          const pendingTopDocs: PendingCollectionDoc[] = topLevelFiles.map((file) => (
          {
            filename: file.filename,
            absPath: file.absPath,
            realPath: file.realPath,
            relPath: file.relPath,
            ext: file.ext,
            tag: config.autoDiscover.tag,
            prepend: false,
          }));
          docs.push(...finalizeCollectionDocs(defId, config.autoDiscover.sort, vaultRootAbs, pendingTopDocs));
        }

        const visitedAutoDirs = new Set<string>([
          normalizeRealKey(autoRootReal),
          normalizeRealKey(fs.existsSync(vaultRootAbs) ? fs.realpathSync(vaultRootAbs) : vaultRootAbs),
        ]);

        const entries = fs.readdirSync(autoRootAbs, { withFileTypes: true })
          .sort((a, b) => compareStringsCaseInsensitive(a.name, b.name));

        for (const entry of entries)
        {
          if (entry.name.startsWith('.') || IGNORED_NAMES.has(entry.name))
          {
            continue;
          }

          const subDirAbs = path.join(autoRootAbs, entry.name);
          let subStat: fs.Stats;
          let subReal: string;
          try
          {
            subStat = fs.statSync(subDirAbs);
            subReal = fs.realpathSync(subDirAbs);
          }
          catch
          {
            continue;
          }

          if (!subStat.isDirectory())
          {
            continue;
          }

          const subRealKey = normalizeRealKey(subReal);
          if (visitedAutoDirs.has(subRealKey))
          {
            continue;
          }
          visitedAutoDirs.add(subRealKey);

          const subFiles = walkDirectorySafe(subDirAbs, true, []);
          if (subFiles.length === 0)
          {
            continue;
          }

          const baseId = slugifyCollectionId(entry.name);
          let subId = baseId;
          let idSuffix = 2;
          while (usedCollectionIds.has(subId))
          {
            subId = `${baseId}_${idSuffix}`;
            idSuffix += 1;
          }
          usedCollectionIds.add(subId);

          const meta = readOptionalSubCollectionMeta(subDirAbs);
          const fallbackTitle = formatFolderTitle(entry.name) || subId;
          const title = meta.title ?? fallbackTitle;
          const icon = meta.icon ?? '📘';
          const tag = meta.tag ?? title;
          const description = meta.description ?? `Auto-discovered collection from ${toPosixPath(config.autoDiscover.root)}/${entry.name}`;
          const category = meta.category?.trim() || config.autoDiscover.category?.trim() || 'General';
          const subcategory = meta.subcategory?.trim() ?? config.autoDiscover.subcategory?.trim() ?? '';
          const sort = meta.sort ?? config.autoDiscover.sort;
          const sortOrder = nextSortOrder;
          nextSortOrder += 1;

          collections.push(
          {
            id: subId,
            title,
            icon,
            tag,
            description,
            category,
            subcategory,
            sort,
            sortOrder,
            sourceDirRel: `${toPosixPath(config.autoDiscover.root)}/${entry.name}`,
            sourceDirAbs: subDirAbs,
            configHash: computeCollectionConfigHash(
            {
              id: subId,
              title,
              icon,
              tag,
              description,
              category,
              subcategory,
              sortOrder,
              sort,
            }),
          });

          const pendingSubDocs: PendingCollectionDoc[] = subFiles.map((file) => (
          {
            filename: file.filename,
            absPath: file.absPath,
            realPath: file.realPath,
            relPath: file.relPath,
            ext: file.ext,
            tag,
            prepend: false,
          }));
          docs.push(...finalizeCollectionDocs(subId, sort, vaultRootAbs, pendingSubDocs));
        }
      }
    }
  }

  return { collections, docs };
}

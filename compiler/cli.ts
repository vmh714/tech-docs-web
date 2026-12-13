import 'dotenv/config';
import path from 'node:path';
import { addCollection, linkExternalFolder, removeCollection } from './lifecycle.js';
import { loadSourcesConfig } from './scanner.js';
import { SortModeSchema } from './schemas.js';
import { compileAllFromVault, syncToLocalDb, syncToRemoteApi } from './sync.js';

interface ParsedCliArgs
{
  command: string;
  flags: Map<string, string | boolean>;
}

function parseArgv(argv: string[]): ParsedCliArgs
{
  const command = argv[0] ?? 'help';
  const flags = new Map<string, string | boolean>();

  for (let i = 1; i < argv.length; i += 1)
  {
    const token = argv[i];
    if (!token.startsWith('--'))
    {
      continue;
    }

    const eqIdx = token.indexOf('=');
    if (eqIdx >= 0)
    {
      const key = token.slice(2, eqIdx);
      const val = token.slice(eqIdx + 1);
      flags.set(key, val);
      continue;
    }

    const key = token.slice(2);
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith('--'))
    {
      flags.set(key, next);
      i += 1;
    }
    else
    {
      flags.set(key, true);
    }
  }

  return { command, flags };
}

function getStringFlag(flags: Map<string, string | boolean>, name: string): string | undefined
{
  const value = flags.get(name);
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

function requireStringFlag(flags: Map<string, string | boolean>, name: string): string
{
  const value = getStringFlag(flags, name);
  if (!value)
  {
    throw new Error(`Missing required flag --${name}`);
  }
  return value;
}

function getBooleanFlag(flags: Map<string, string | boolean>, name: string): boolean
{
  return flags.get(name) === true || flags.get(name) === 'true';
}

function resolveConfigPath(flags: Map<string, string | boolean>): string
{
  const custom = getStringFlag(flags, 'config');
  return custom ? path.resolve(custom) : path.resolve(process.cwd(), 'sources.config.json');
}

function printValidationIssues(
  errors: ReadonlyArray<{ code: string; docId?: string; collectionId?: string; message: string }>,
  warnings: ReadonlyArray<{ code: string; docId?: string; collectionId?: string; message: string }>
): void
{
  for (const err of errors)
  {
    const target = err.docId ?? err.collectionId ?? 'global';
    console.error(`[ERROR][${err.code}] (${target}): ${err.message}`);
  }
  for (const warn of warnings)
  {
    const target = warn.docId ?? warn.collectionId ?? 'global';
    console.warn(`[WARN][${warn.code}] (${target}): ${warn.message}`);
  }
}

async function runCli(argv: string[]): Promise<void>
{
  const { command, flags } = parseArgv(argv);
  const configPath = resolveConfigPath(flags);

  if (command === 'add')
  {
    const id = requireStringFlag(flags, 'id');
    const sourceDir = requireStringFlag(flags, 'dir');
    const title = requireStringFlag(flags, 'title');
    const icon = getStringFlag(flags, 'icon');
    const tag = getStringFlag(flags, 'tag');
    const description = getStringFlag(flags, 'description');
    const category = getStringFlag(flags, 'category');
    const subcategory = getStringFlag(flags, 'subcategory');
    const rawSort = getStringFlag(flags, 'sort');
    const sort = rawSort ? SortModeSchema.parse(rawSort) : undefined;
    const recursive = getBooleanFlag(flags, 'recursive');

    const updated = addCollection(configPath, {
      id,
      sourceDir,
      title,
      icon,
      tag,
      description,
      category,
      subcategory,
      sort,
      recursive,
    });
    console.log(`Added collection "${id}". Total collections: ${updated.collections.length}`);
    return;
  }

  if (command === 'link')
  {
    const targetAbsDir = requireStringFlag(flags, 'target');
    const name = requireStringFlag(flags, 'name');
    const title = getStringFlag(flags, 'title');
    const icon = getStringFlag(flags, 'icon');
    const tag = getStringFlag(flags, 'tag');
    const description = getStringFlag(flags, 'description');
    const category = getStringFlag(flags, 'category');
    const subcategory = getStringFlag(flags, 'subcategory');
    const rawSort = getStringFlag(flags, 'sort');
    const sort = rawSort ? SortModeSchema.parse(rawSort) : undefined;
    const dryRun = getBooleanFlag(flags, 'dry-run');

    const res = linkExternalFolder(configPath, {
      targetAbsDir,
      name,
      title,
      icon,
      tag,
      description,
      category,
      subcategory,
      sort,
      dryRun,
    });
    console.log(`${res.executed ? 'Linked' : 'Dry-run'}: ${res.command}`);
    return;
  }

  if (command === 'remove')
  {
    const id = requireStringFlag(flags, 'id');
    const updated = removeCollection(configPath, id);
    console.log(`Removed collection "${id}". Remaining collections: ${updated.collections.length}`);
    return;
  }

  if (command === 'validate')
  {
    const collectionId = getStringFlag(flags, 'collection');
    const strict = getBooleanFlag(flags, 'strict');
    const config = loadSourcesConfig(configPath);
    const result = await compileAllFromVault(config, { collectionId, strict });

    printValidationIssues(result.validation.errors, result.validation.warnings);
    console.log(
      `Validated ${result.validation.totalCollections} collections, ${result.validation.totalDocs} docs ` +
      `(${result.validation.errors.length} errors, ${result.validation.warnings.length} warnings).`
    );

    if (!result.validation.ok)
    {
      process.exitCode = 1;
    }
    return;
  }

  if (command === 'audit')
  {
    const collectionId = getStringFlag(flags, 'collection');
    const config = loadSourcesConfig(configPath);
    const result = await compileAllFromVault(config, { collectionId });

    for (const col of result.collections)
    {
      const colDocs = result.docs.filter((d) => d.collectionId === col.id);
      const asciiDocs = colDocs.filter((d) => d.asciiPendingCount > 0).length;
      const asciiTotal = colDocs.reduce((sum, d) => sum + d.asciiPendingCount, 0);
      const fenceDocs = colDocs.filter((d) => d.brokenFenceCount > 0).length;
      const fenceTotal = colDocs.reduce((sum, d) => sum + d.brokenFenceCount, 0);

      console.log(
        `${col.id.padEnd(20)} docs=${String(colDocs.length).padStart(3)}  ` +
        `asciiPending=${asciiTotal} (${asciiDocs} docs)  ` +
        `brokenFences=${fenceTotal} (${fenceDocs} docs)`
      );
    }
    return;
  }

  if (command === 'sync')
  {
    const collectionId = getStringFlag(flags, 'collection');
    const strict = getBooleanFlag(flags, 'strict');
    const full = getBooleanFlag(flags, 'full');
    const local = getBooleanFlag(flags, 'local');

    const config = loadSourcesConfig(configPath);
    const compiled = await compileAllFromVault(config, { collectionId, strict });

    printValidationIssues(compiled.validation.errors, compiled.validation.warnings);
    if (!compiled.validation.ok)
    {
      console.error('Sync aborted: contract validation failed.');
      process.exitCode = 1;
      return;
    }

    if (local)
    {
      const summary = await syncToLocalDb(compiled, { full, collectionId });
      console.log(
        `Local sync completed: upserted=${summary.upserted}, deleted=${summary.deleted}, ` +
        `skipped=${summary.skipped}, chunks=${summary.chunks}, durationMs=${summary.durationMs}`
      );
      return;
    }

    const targetUrl =
      getStringFlag(flags, 'target') ??
      (process.env.SYNC_TARGET_URL?.trim() || process.env.SYNC_API_URL?.trim());
    const apiKey = getStringFlag(flags, 'api-key') ?? process.env.SYNC_API_KEY?.trim();

    if (!targetUrl || !apiKey)
    {
      throw new Error('Remote sync requires --target (or SYNC_TARGET_URL) and --api-key (or SYNC_API_KEY), or pass --local');
    }

    const summary = await syncToRemoteApi(compiled, {
      targetUrl,
      apiKey,
      full,
      collectionId,
    });
    console.log(
      `Remote sync completed: upserted=${summary.upserted}, deleted=${summary.deleted}, ` +
      `skipped=${summary.skipped}, chunks=${summary.chunks}, durationMs=${summary.durationMs}`
    );
    return;
  }

  console.log(
    'Usage: tsx compiler/cli.ts <add|link|remove|validate|audit|sync> [--local] [--full] [--collection <id>] [--strict]'
  );
}

runCli(process.argv.slice(2)).catch((err: unknown) =>
{
  const message = err instanceof Error ? err.message : String(err);
  console.error(`CLI error: ${message}`);
  process.exitCode = 1;
});

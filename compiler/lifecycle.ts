import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadSourcesConfig } from './scanner';
import {
  type CollectionSource,
  CollectionSourceSchema,
  type SortMode,
  type SourcesConfig,
  SourcesConfigSchema,
  type SubCollectionMeta,
  SubCollectionMetaSchema,
} from './schemas';

export interface AddCollectionInput
{
  id: string;
  sourceDir: string;
  title: string;
  icon?: string;
  tag?: string;
  description?: string;
  category?: string;
  subcategory?: string;
  sort?: SortMode;
  recursive?: boolean;
  skipFiles?: string[];
}

export interface LinkExternalFolderOptions
{
  targetAbsDir: string;
  name: string;
  title?: string;
  icon?: string;
  tag?: string;
  description?: string;
  category?: string;
  subcategory?: string;
  sort?: SortMode;
  dryRun?: boolean;
}

export interface LinkExternalFolderResult
{
  junctionPath: string;
  targetAbsDir: string;
  metaPath?: string;
  executed: boolean;
  command: string;
}

function toPosixPath(value: string): string
{
  return value.replace(/\\/g, '/');
}

function writeSourcesConfig(configPath: string, config: SourcesConfig): SourcesConfig
{
  const validated = SourcesConfigSchema.parse(config);
  const resolvedPath = path.resolve(configPath);
  fs.writeFileSync(resolvedPath, `${JSON.stringify(validated, null, 2)}\n`, 'utf-8');
  return validated;
}

/**
 * Registers a new collection in `sources.config.json` after verifying ID uniqueness
 * and existence of the source directory inside or relative to `vaultRoot`.
 */
export function addCollection(configPath: string, input: AddCollectionInput): SourcesConfig
{
  const resolvedConfigPath = path.resolve(configPath);
  const config = loadSourcesConfig(resolvedConfigPath);

  if (input.id === config.autoDiscover.defaultCollectionId)
  {
    throw new Error(`Collection ID "${input.id}" conflicts with autoDiscover.defaultCollectionId`);
  }

  if (config.collections.some((col) => col.id === input.id))
  {
    throw new Error(`Collection ID "${input.id}" already exists in ${resolvedConfigPath}`);
  }

  const vaultRootAbs = path.resolve(config.vaultRoot);
  const resolvedSourceDir = path.isAbsolute(input.sourceDir)
    ? path.resolve(input.sourceDir)
    : path.resolve(vaultRootAbs, input.sourceDir);

  if (!fs.existsSync(resolvedSourceDir))
  {
    throw new Error(`Source directory does not exist: ${resolvedSourceDir}`);
  }

  if (!fs.statSync(resolvedSourceDir).isDirectory())
  {
    throw new Error(`Source path is not a directory: ${resolvedSourceDir}`);
  }

  const relFromVault = path.relative(vaultRootAbs, resolvedSourceDir);
  const storedSourceDir = relFromVault.length > 0 && !relFromVault.startsWith('..') && !path.isAbsolute(relFromVault)
    ? toPosixPath(relFromVault)
    : toPosixPath(input.sourceDir);

  const newCollection: CollectionSource = CollectionSourceSchema.parse(
  {
    id: input.id,
    title: input.title,
    icon: input.icon ?? '📚',
    tag: input.tag ?? input.title,
    description: input.description ?? '',
    ...(input.category !== undefined ? { category: input.category } : {}),
    ...(input.subcategory !== undefined ? { subcategory: input.subcategory } : {}),
    sourceDir: storedSourceDir,
    sort: input.sort ?? 'numeric',
    recursive: input.recursive ?? false,
    skipFiles: input.skipFiles ?? [],
  });

  const updatedConfig: SourcesConfig =
  {
    ...config,
    collections: [...config.collections, newCollection],
  };

  return writeSourcesConfig(resolvedConfigPath, updatedConfig);
}

/**
 * Removes a collection by ID from `sources.config.json`.
 */
export function removeCollection(configPath: string, collectionId: string): SourcesConfig
{
  const resolvedConfigPath = path.resolve(configPath);
  const config = loadSourcesConfig(resolvedConfigPath);

  const exists = config.collections.some((col) => col.id === collectionId);
  if (!exists)
  {
    throw new Error(`Collection "${collectionId}" not found in ${resolvedConfigPath}`);
  }

  const updatedConfig: SourcesConfig =
  {
    ...config,
    collections: config.collections.filter((col) => col.id !== collectionId),
  };

  return writeSourcesConfig(resolvedConfigPath, updatedConfig);
}

/**
 * Links an external directory into `<vaultRoot>/<autoDiscover.root>/<name>`
 * using a Windows NTFS Junction (`cmd /c mklink /J`) on win32 or a symlink on POSIX,
 * and optionally writes `_meta.json` when collection metadata is provided.
 */
export function linkExternalFolder(
  configPath: string,
  options: LinkExternalFolderOptions
): LinkExternalFolderResult
{
  if (!/^[a-z0-9_]+$/.test(options.name))
  {
    throw new Error(`Invalid link name "${options.name}". Expected /^[a-z0-9_]+$/`);
  }

  const resolvedTarget = path.resolve(options.targetAbsDir);
  if (!fs.existsSync(resolvedTarget))
  {
    throw new Error(`Target directory does not exist: ${resolvedTarget}`);
  }

  if (!fs.statSync(resolvedTarget).isDirectory())
  {
    throw new Error(`Target path is not a directory: ${resolvedTarget}`);
  }

  const config = loadSourcesConfig(path.resolve(configPath));
  const vaultRootAbs = path.resolve(config.vaultRoot);
  const autoDiscoverAbs = path.resolve(vaultRootAbs, config.autoDiscover.root);
  const junctionPath = path.join(autoDiscoverAbs, options.name);

  if (fs.existsSync(junctionPath))
  {
    throw new Error(`Junction path already exists: ${junctionPath}`);
  }

  const metaInput: SubCollectionMeta = {};
  if (options.title !== undefined)
  {
    metaInput.title = options.title;
  }
  if (options.icon !== undefined)
  {
    metaInput.icon = options.icon;
  }
  if (options.tag !== undefined)
  {
    metaInput.tag = options.tag;
  }
  if (options.description !== undefined)
  {
    metaInput.description = options.description;
  }
  if (options.category !== undefined)
  {
    metaInput.category = options.category;
  }
  if (options.subcategory !== undefined)
  {
    metaInput.subcategory = options.subcategory;
  }
  if (options.sort !== undefined)
  {
    metaInput.sort = options.sort;
  }

  const hasMeta = Object.keys(metaInput).length > 0;
  const validatedMeta = hasMeta ? SubCollectionMetaSchema.parse(metaInput) : null;
  const metaPath = validatedMeta ? path.join(junctionPath, '_meta.json') : undefined;
  const command = process.platform === 'win32'
    ? `cmd /c mklink /J "${junctionPath}" "${resolvedTarget}"`
    : `ln -s "${resolvedTarget}" "${junctionPath}"`;

  if (options.dryRun)
  {
    return {
      junctionPath,
      targetAbsDir: resolvedTarget,
      metaPath,
      executed: false,
      command,
    };
  }

  fs.mkdirSync(autoDiscoverAbs, { recursive: true });

  if (process.platform === 'win32')
  {
    execFileSync('cmd', ['/c', 'mklink', '/J', junctionPath, resolvedTarget], { stdio: 'pipe' });
  }
  else
  {
    fs.symlinkSync(resolvedTarget, junctionPath, 'dir');
  }

  if (validatedMeta && metaPath)
  {
    fs.writeFileSync(metaPath, `${JSON.stringify(validatedMeta, null, 2)}\n`, 'utf-8');
  }

  return {
    junctionPath,
    targetAbsDir: resolvedTarget,
    metaPath,
    executed: true,
    command,
  };
}

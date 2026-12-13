import 'dotenv/config';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { type Client, createClient } from '@libsql/client';

const DEFAULT_DATABASE_URL = 'file:./.local/techdocs.db';

let singletonClient: Client | null = null;
let singletonUrl: string | null = null;

/**
 * Resolves a libSQL/SQLite database URL, ensuring Windows-safe absolute file:// URLs
 * and creating parent directories automatically for local file-backed databases.
 */
export function resolveDatabaseUrl(customUrl?: string): string
{
  const rawUrl = (customUrl ?? process.env.TURSO_DATABASE_URL ?? DEFAULT_DATABASE_URL).trim();
  const effectiveUrl = rawUrl.length > 0 ? rawUrl : DEFAULT_DATABASE_URL;

  if (effectiveUrl === ':memory:' || effectiveUrl.startsWith('file::memory:'))
  {
    return effectiveUrl;
  }

  if (!effectiveUrl.startsWith('file:'))
  {
    return effectiveUrl;
  }

  let absPath: string;
  let querySuffix = '';

  if (effectiveUrl.startsWith('file://'))
  {
    const parsed = new URL(effectiveUrl);
    querySuffix = parsed.search;
    parsed.search = '';
    absPath = fileURLToPath(parsed);
  }
  else
  {
    const withoutScheme = effectiveUrl.slice('file:'.length);
    const queryIndex = withoutScheme.indexOf('?');
    const filePart = queryIndex >= 0 ? withoutScheme.slice(0, queryIndex) : withoutScheme;
    querySuffix = queryIndex >= 0 ? withoutScheme.slice(queryIndex) : '';
    absPath = resolve(process.cwd(), filePart);
  }

  mkdirSync(dirname(absPath), { recursive: true });
  return `${pathToFileURL(absPath).href}${querySuffix}`;
}

/**
 * Creates a new @libsql/client instance for local SQLite or remote Turso libSQL.
 */
export function createDbClient(customUrl?: string, customAuthToken?: string): Client
{
  const url = resolveDatabaseUrl(customUrl);
  const isRemote = url.startsWith('libsql://') || url.startsWith('https://') || url.startsWith('http://') || url.startsWith('wss://') || url.startsWith('ws://');
  const rawToken = customAuthToken ?? process.env.TURSO_AUTH_TOKEN;
  const authToken = rawToken && rawToken.trim().length > 0 ? rawToken.trim() : undefined;

  if (isRemote && authToken)
  {
    return createClient({ url, authToken });
  }

  return createClient({ url });
}

/**
 * Returns a shared singleton @libsql/client instance for runtime/API usage.
 */
export function getDbClient(): Client
{
  const resolvedUrl = resolveDatabaseUrl();
  if (!singletonClient || singletonUrl !== resolvedUrl)
  {
    singletonClient = createDbClient(resolvedUrl);
    singletonUrl = resolvedUrl;
  }

  return singletonClient;
}

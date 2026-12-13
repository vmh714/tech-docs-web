import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Client } from '@libsql/client';
import { createDbClient } from './client.js';

/**
 * Splits a SQL script into executable statements on `;` outside string literals,
 * line/block comments, and BEGIN...END trigger blocks.
 */
export function splitSqlStatements(sql: string): string[]
{
  const statements: string[] = [];
  let current = '';
  let inSingleQuote = false;
  let inDoubleQuote = false;
  let inLineComment = false;
  let inBlockComment = false;
  let beginDepth = 0;

  for (let i = 0; i < sql.length; i += 1)
  {
    const ch = sql[i];
    const next = sql[i + 1] ?? '';

    if (inLineComment)
    {
      current += ch;
      if (ch === '\n')
      {
        inLineComment = false;
      }
      continue;
    }

    if (inBlockComment)
    {
      current += ch;
      if (ch === '*' && next === '/')
      {
        current += next;
        i += 1;
        inBlockComment = false;
      }
      continue;
    }

    if (inSingleQuote)
    {
      current += ch;
      if (ch === "'" && next === "'")
      {
        current += next;
        i += 1;
      }
      else if (ch === "'")
      {
        inSingleQuote = false;
      }
      continue;
    }

    if (inDoubleQuote)
    {
      current += ch;
      if (ch === '"' && next === '"')
      {
        current += next;
        i += 1;
      }
      else if (ch === '"')
      {
        inDoubleQuote = false;
      }
      continue;
    }

    if (ch === '-' && next === '-')
    {
      current += ch + next;
      i += 1;
      inLineComment = true;
      continue;
    }

    if (ch === '/' && next === '*')
    {
      current += ch + next;
      i += 1;
      inBlockComment = true;
      continue;
    }

    if (ch === "'")
    {
      current += ch;
      inSingleQuote = true;
      continue;
    }

    if (ch === '"')
    {
      current += ch;
      inDoubleQuote = true;
      continue;
    }

    if (/[A-Za-z_]/.test(ch))
    {
      const prev = sql[i - 1] ?? ' ';
      if (!/[A-Za-z0-9_]/.test(prev))
      {
        const rest = sql.slice(i);
        if (/^BEGIN\b/i.test(rest))
        {
          beginDepth += 1;
        }
        else if (/^END\b/i.test(rest) && beginDepth > 0)
        {
          beginDepth -= 1;
        }
      }
    }

    if (ch === ';' && beginDepth === 0)
    {
      const trimmed = current.trim();
      if (trimmed.length > 0)
      {
        statements.push(trimmed);
      }
      current = '';
      continue;
    }

    current += ch;
  }

  const trailing = current.trim();
  if (trailing.length > 0)
  {
    statements.push(trailing);
  }

  return statements;
}

/**
 * Executes db/schema.sql statements sequentially and idempotently against the given client.
 */
export async function runMigrations(client: Client): Promise<void>
{
  const schemaPath = resolve(dirname(fileURLToPath(import.meta.url)), 'schema.sql');
  const schemaSql = readFileSync(schemaPath, 'utf-8');
  const statements = splitSqlStatements(schemaSql);

  for (const statement of statements)
  {
    await client.execute(statement);
  }
}

async function main(): Promise<void>
{
  const client = createDbClient();
  try
  {
    await runMigrations(client);
    console.log('Database migration completed successfully.');
  }
  finally
  {
    client.close();
  }
}

const currentFilePath = resolve(fileURLToPath(import.meta.url));
const entryFilePath = process.argv[1] ? resolve(process.argv[1]) : '';

if (currentFilePath === entryFilePath)
{
  main().catch((err: unknown) =>
  {
    console.error('Database migration failed:', err);
    process.exitCode = 1;
  });
}

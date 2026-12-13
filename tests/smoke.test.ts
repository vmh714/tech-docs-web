import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

interface SourcesConfigSmoke
{
  vaultRoot: string;
  autoDiscover: {
    enabled: boolean;
    root: string;
    defaultCollectionId: string;
  };
  collections: Array<{
    id: string;
    title: string;
    sourceDir: string;
    sort: string;
  }>;
}

describe('sources.config.json smoke check', () =>
{
  it('defines 6 configured collections and disables autoDiscover', () =>
  {
    const configPath = resolve(process.cwd(), 'sources.config.json');
    const raw = readFileSync(configPath, 'utf-8');
    const config = JSON.parse(raw) as SourcesConfigSmoke;

    expect(config.autoDiscover.enabled).toBe(false);
    expect(config.autoDiscover.defaultCollectionId).toBe('knowledge_notes');
    expect(config.collections).toHaveLength(6);
    expect(config.collections.map((c) => c.id)).toEqual([
      'tlpi',
      'eldd',
      'ldd3',
      'cpp',
      'cpp_slide',
      'rust',
    ]);
  });
});

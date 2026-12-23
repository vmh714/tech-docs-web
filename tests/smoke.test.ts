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
    category?: string;
    subcategory?: string;
  };
  collections: Array<{
    id: string;
    title: string;
    category?: string;
    subcategory?: string;
    sourceDir: string;
    sort: string;
  }>;
}

describe('sources.config.json smoke check', () =>
{
  it('defines 7 configured collections and disables autoDiscover', () =>
  {
    const configPath = resolve(process.cwd(), 'sources.config.json');
    const raw = readFileSync(configPath, 'utf-8');
    const config = JSON.parse(raw) as SourcesConfigSmoke;

    expect(config.autoDiscover.enabled).toBe(false);
    expect(config.autoDiscover.defaultCollectionId).toBe('knowledge_notes');
    expect(config.autoDiscover.category).toBe('Knowledge Notes');
    expect(config.autoDiscover.subcategory).toBe('');
    expect(config.collections).toHaveLength(7);
    expect(config.collections.map((c) => c.id)).toEqual([
      'cpp',
      'cpp_slide',
      'rust',
      'tlpi',
      'eldd',
      'ldd3',
      'rust_basics',
    ]);
    expect(
      config.collections.map((c) => ({
        id: c.id,
        category: c.category,
        subcategory: c.subcategory,
      })),
    ).toEqual([
      { id: 'cpp', category: 'Programming Language Knowledge', subcategory: 'C++' },
      { id: 'cpp_slide', category: 'Programming Language Knowledge', subcategory: 'C++' },
      { id: 'rust', category: 'Programming Language Knowledge', subcategory: 'Rust' },
      { id: 'tlpi', category: 'Books', subcategory: 'OS' },
      { id: 'eldd', category: 'Books', subcategory: 'OS' },
      { id: 'ldd3', category: 'Books', subcategory: 'OS' },
      { id: 'rust_basics', category: 'Programming Language Knowledge', subcategory: 'Rust' },
    ]);
  });
});

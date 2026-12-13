import { describe, expect, it } from 'vitest';
import {
  getCategoryIcon,
  groupCollectionsByCategory,
  slugifyCategory,
} from '../src/lib/categories.js';

describe('categories grouping helpers', () =>
{
  it('slugifies category names to lowercase ASCII slugs', () =>
  {
    expect(slugifyCategory('Programming Language Knowledge')).toBe(
      'programming-language-knowledge',
    );
    expect(slugifyCategory('Books')).toBe('books');
    expect(slugifyCategory('Kiến thức Hệ thống & nhúng')).toBe('kien-thuc-he-thong-nhung');
    expect(slugifyCategory('   ')).toBe('general');
  });

  it('resolves known category icons and falls back for unknown categories', () =>
  {
    expect(getCategoryIcon('Programming Language Knowledge')).toBe('💻');
    expect(getCategoryIcon('Books')).toBe('📚');
    expect(getCategoryIcon('Embedded Hardware')).toBe('📂');
    expect(getCategoryIcon('')).toBe('📂');
  });

  it('preserves category and subcategory insertion order and aggregates totals', () =>
  {
    const input = [
      {
        id: 'cpp',
        category: 'Programming Language Knowledge',
        subcategory: 'C++',
        docCount: 12,
      },
      {
        id: 'cpp_slide',
        category: 'Programming Language Knowledge',
        subcategory: 'C++',
        docCount: 8,
      },
      {
        id: 'rust',
        category: 'Programming Language Knowledge',
        subcategory: 'Rust',
        docCount: 10,
      },
      {
        id: 'tlpi',
        category: 'Books',
        subcategory: 'OS',
        docCount: 64,
      },
      {
        id: 'eldd',
        category: 'Books',
        subcategory: 'OS',
        docCount: 21,
      },
      {
        id: 'ldd3',
        category: 'Books',
        subcategory: 'OS',
        docCount: 18,
      },
    ];

    const groups = groupCollectionsByCategory(input);

    expect(groups).toHaveLength(2);

    expect(groups[0]).toMatchObject({
      name: 'Programming Language Knowledge',
      slug: 'programming-language-knowledge',
      icon: '💻',
      totalCollections: 3,
      totalDocs: 30,
    });
    expect(groups[0]?.subcategories.map((sub) => sub.name)).toEqual(['C++', 'Rust']);
    expect(groups[0]?.subcategories[0]?.collections.map((c) => c.id)).toEqual([
      'cpp',
      'cpp_slide',
    ]);
    expect(groups[0]?.subcategories[1]?.collections.map((c) => c.id)).toEqual(['rust']);

    expect(groups[1]).toMatchObject({
      name: 'Books',
      slug: 'books',
      icon: '📚',
      totalCollections: 3,
      totalDocs: 103,
    });
    expect(groups[1]?.subcategories.map((sub) => sub.name)).toEqual(['OS']);
    expect(groups[1]?.subcategories[0]?.collections.map((c) => c.id)).toEqual([
      'tlpi',
      'eldd',
      'ldd3',
    ]);
  });

  it('handles empty subcategory, blank category, and missing docCount', () =>
  {
    const input = [
      {
        id: 'notes',
        category: '  ',
        subcategory: '   ',
      },
      {
        id: 'misc',
        category: 'Custom Topic',
        subcategory: '',
        docCount: 5,
      },
    ];

    const groups = groupCollectionsByCategory(input);

    expect(groups).toHaveLength(2);
    expect(groups[0]).toMatchObject({
      name: 'General',
      slug: 'general',
      icon: '📂',
      totalCollections: 1,
      totalDocs: 0,
    });
    expect(groups[0]?.subcategories).toEqual([
      {
        name: '',
        collections: [input[0]],
      },
    ]);

    expect(groups[1]).toMatchObject({
      name: 'Custom Topic',
      slug: 'custom-topic',
      icon: '📂',
      totalCollections: 1,
      totalDocs: 5,
    });
    expect(groups[1]?.subcategories[0]?.name).toBe('');
  });
});

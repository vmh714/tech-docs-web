import { normalizeVietnameseSearchText } from './vietnamese.js';

export interface SubcategoryGroup<T>
{
  name: string;
  collections: T[];
}

export interface CategoryGroup<T>
{
  name: string;
  slug: string;
  icon: string;
  totalCollections: number;
  totalDocs: number;
  subcategories: SubcategoryGroup<T>[];
}

const CATEGORY_ICONS: Readonly<Record<string, string>> = {
  'Programming Language Knowledge': '💻',
  Books: '📚',
};

const DEFAULT_CATEGORY_NAME = 'General';
const DEFAULT_CATEGORY_ICON = '📂';

/**
 * Convert a category display name into a lowercase ASCII slug safe for CSS/data attributes.
 */
export function slugifyCategory(name: string): string
{
  const normalized = normalizeVietnameseSearchText(name)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

  return normalized.length > 0 ? normalized : 'general';
}

/**
 * Resolve the display icon for a top-level collection category.
 */
export function getCategoryIcon(name: string): string
{
  const trimmed = name.trim();
  return CATEGORY_ICONS[trimmed] ?? DEFAULT_CATEGORY_ICON;
}

/**
 * Group ordered collections into categories and subcategories while preserving input order.
 */
export function groupCollectionsByCategory<
  T extends { category: string; subcategory: string; docCount?: number },
>(collections: readonly T[]): CategoryGroup<T>[]
{
  interface MutableCategoryBucket
  {
    name: string;
    slug: string;
    icon: string;
    totalCollections: number;
    totalDocs: number;
    subcategoryMap: Map<string, SubcategoryGroup<T>>;
  }

  const categoryMap = new Map<string, MutableCategoryBucket>();

  for (const col of collections)
  {
    const categoryName = col.category.trim() || DEFAULT_CATEGORY_NAME;
    const subcategoryName = col.subcategory.trim();

    let bucket = categoryMap.get(categoryName);
    if (!bucket)
    {
      bucket = {
        name: categoryName,
        slug: slugifyCategory(categoryName),
        icon: getCategoryIcon(categoryName),
        totalCollections: 0,
        totalDocs: 0,
        subcategoryMap: new Map<string, SubcategoryGroup<T>>(),
      };
      categoryMap.set(categoryName, bucket);
    }

    bucket.totalCollections += 1;
    bucket.totalDocs += col.docCount ?? 0;

    let subGroup = bucket.subcategoryMap.get(subcategoryName);
    if (!subGroup)
    {
      subGroup = {
        name: subcategoryName,
        collections: [],
      };
      bucket.subcategoryMap.set(subcategoryName, subGroup);
    }

    subGroup.collections.push(col);
  }

  const result: CategoryGroup<T>[] = [];
  for (const bucket of categoryMap.values())
  {
    result.push({
      name: bucket.name,
      slug: bucket.slug,
      icon: bucket.icon,
      totalCollections: bucket.totalCollections,
      totalDocs: bucket.totalDocs,
      subcategories: Array.from(bucket.subcategoryMap.values()),
    });
  }

  return result;
}

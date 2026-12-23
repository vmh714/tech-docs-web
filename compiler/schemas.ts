import { z } from 'zod';

export const SortModeSchema = z.enum(['chapter', 'numeric', 'alpha']);
export type SortMode = z.infer<typeof SortModeSchema>;

export const ExtraFileSchema = z.object(
{
  path: z.string().min(1),
  slug: z.string().regex(/^[a-z0-9_\-]+$/),
  tag: z.string().optional(),
  prepend: z.boolean().optional(),
});
export type ExtraFile = z.infer<typeof ExtraFileSchema>;

export const CollectionSourceSchema = z.object(
{
  id: z.string().regex(/^[a-z0-9_]+$/),
  title: z.string().min(1),
  icon: z.string().min(1),
  tag: z.string().min(1),
  description: z.string(),
  category: z.string().min(1).optional(),
  subcategory: z.string().optional(),
  sourceDir: z.string().min(1),
  sort: SortModeSchema,
  recursive: z.boolean().default(false),
  skipFiles: z.array(z.string()).default([]),
  skipDirs: z.array(z.string()).default([]),
  extraFiles: z.array(ExtraFileSchema).optional(),
});
export type CollectionSource = z.infer<typeof CollectionSourceSchema>;

export const AutoDiscoverSchema = z.object(
{
  enabled: z.boolean(),
  root: z.string().min(1),
  defaultCollectionId: z.string().regex(/^[a-z0-9_]+$/),
  title: z.string().min(1),
  icon: z.string().min(1),
  tag: z.string().min(1),
  description: z.string(),
  category: z.string().min(1).optional(),
  subcategory: z.string().optional(),
  sort: SortModeSchema,
});
export type AutoDiscover = z.infer<typeof AutoDiscoverSchema>;

export const SourcesConfigSchema = z.object(
{
  vaultRoot: z.string().min(1),
  autoDiscover: AutoDiscoverSchema,
  collections: z.array(CollectionSourceSchema),
});
export type SourcesConfig = z.infer<typeof SourcesConfigSchema>;

export const SubCollectionMetaSchema = z.object(
{
  title: z.string().min(1).optional(),
  icon: z.string().min(1).optional(),
  tag: z.string().min(1).optional(),
  description: z.string().optional(),
  category: z.string().min(1).optional(),
  subcategory: z.string().optional(),
  sort: SortModeSchema.optional(),
});
export type SubCollectionMeta = z.infer<typeof SubCollectionMetaSchema>;

export const TocHeadingSchema = z.object(
{
  level: z.union([z.literal(2), z.literal(3)]),
  id: z.string().min(1),
  text: z.string().min(1),
});
export type TocHeading = z.infer<typeof TocHeadingSchema>;

export const CollectionPayloadSchema = z.object(
{
  id: z.string().regex(/^[a-z0-9_]+$/),
  title: z.string().min(1),
  icon: z.string().min(1),
  tag: z.string().min(1),
  description: z.string(),
  category: z.string().min(1).default('General'),
  subcategory: z.string().default(''),
  sortOrder: z.number().int().nonnegative(),
  configHash: z.string().min(1),
});
export type CollectionPayload = z.infer<typeof CollectionPayloadSchema>;

export const DocPayloadSchema = z.object(
{
  id: z.string().min(1),
  collectionId: z.string().regex(/^[a-z0-9_]+$/),
  slug: z.string().regex(/^[a-z0-9_\-]+$/),
  docOrder: z.number().int().nonnegative(),
  chapterLabel: z.string().min(1),
  title: z.string().min(1),
  tag: z.string().min(1),
  mode: z.enum(['article', 'standalone']),
  canonicalHtml: z.string().min(1),
  headings: z.array(TocHeadingSchema),
  plainText: z.string(),
  searchAscii: z.string(),
  sourceRelPath: z.string().min(1),
  contentHash: z.string().min(1),
  asciiPendingCount: z.number().int().nonnegative(),
  brokenFenceCount: z.number().int().nonnegative(),
  prevSlug: z.string().nullable(),
  nextSlug: z.string().nullable(),
});
export type DocPayload = z.infer<typeof DocPayloadSchema>;

export const SyncBatchPayloadSchema = z.object(
{
  collections: z.array(CollectionPayloadSchema),
  upsertDocs: z.array(DocPayloadSchema).max(50),
  deleteDocIds: z.array(z.string()),
  deleteCollectionIds: z.array(z.string()).optional(),
  syncTimestamp: z.string().min(1),
});
export type SyncBatchPayload = z.infer<typeof SyncBatchPayloadSchema>;

export const SearchQuerySchema = z.object(
{
  q: z.string().max(200).default(''),
  collection: z.string().regex(/^[a-z0-9_]+$/).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export type SearchQuery = z.infer<typeof SearchQuerySchema>;

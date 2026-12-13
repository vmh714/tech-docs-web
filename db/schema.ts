export const SCHEMA_SQL = `CREATE TABLE IF NOT EXISTS collections (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    icon TEXT NOT NULL,
    tag TEXT NOT NULL,
    description TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'General',
    subcategory TEXT NOT NULL DEFAULT '',
    sort_order INTEGER NOT NULL DEFAULT 0,
    config_hash TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS docs (
    id TEXT PRIMARY KEY,
    collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
    slug TEXT NOT NULL,
    doc_order INTEGER NOT NULL,
    chapter_label TEXT NOT NULL,
    title TEXT NOT NULL,
    tag TEXT NOT NULL,
    mode TEXT NOT NULL CHECK (mode IN ('article', 'standalone')),
    canonical_html TEXT NOT NULL,
    headings_json TEXT NOT NULL,
    plain_text TEXT NOT NULL,
    search_ascii TEXT NOT NULL,
    source_rel_path TEXT NOT NULL,
    content_hash TEXT NOT NULL,
    ascii_pending_count INTEGER NOT NULL DEFAULT 0,
    broken_fence_count INTEGER NOT NULL DEFAULT 0,
    prev_slug TEXT,
    next_slug TEXT,
    updated_at TEXT NOT NULL,
    UNIQUE (collection_id, slug)
);

CREATE INDEX IF NOT EXISTS idx_docs_collection_order
    ON docs (collection_id, doc_order);

CREATE VIRTUAL TABLE IF NOT EXISTS docs_fts USING fts5 (
    doc_id UNINDEXED,
    collection_id UNINDEXED,
    title,
    plain_text,
    search_ascii,
    tokenize = 'unicode61 remove_diacritics 2'
);

CREATE TABLE IF NOT EXISTS sync_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
`;

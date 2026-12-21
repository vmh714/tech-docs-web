# 02 — System Architecture & Technical Specification (v4.1 · A + C)

> **Trạng thái:** `v4.1` — Đã chốt yêu cầu & triển khai  
> **Căn cứ:** [AGENTS.md](../AGENTS.md) và [01-intent.md](./01-intent.md)

---

## 1. Tổng quan Kiến trúc A + C & Cấu trúc Repository

Hệ thống vận hành theo mô hình **One-Way Local Sync (A + C)**: nguồn tài liệu biên soạn tại **Obsidian Vault cục bộ**; **Local Compiler & Lifecycle CLI** biên dịch sang Canonical HTML, kiểm định hợp đồng và đẩy delta SHA-256 qua **Backend Sync API** vào **Turso (libSQL)**; **Astro SSR trên Vercel** phục vụ trực tiếp từ DB kèm Edge HTTP Cache.

```text
tech_docs_web/
├── AGENTS.md                        # Context Root & Hard Guardrails
├── .agents/skills/                  # Bộ skill đa-agent (dev-loop, code-review, visual-qa)
│   ├── techdocs-dev-loop/SKILL.md
│   ├── techdocs-code-review/SKILL.md
│   └── techdocs-visual-qa/
│       ├── SKILL.md
│       └── scripts/                 # dom_probe.js & cdp_audit.mjs (4 viewports)
├── package.json                     # docs:add/link/remove/sync/validate/audit, typecheck, lint, test, build
├── tsconfig.json                    # TypeScript strict mode
├── biome.json                       # Formatter (Allman brace) & Linter
├── vitest.config.ts                 # Test runner
├── astro.config.mjs                 # output: "server", adapter: @astrojs/vercel
├── vercel.json                      # Edge Cache headers
├── .env.example                     # TURSO_DATABASE_URL, TURSO_AUTH_TOKEN, SYNC_API_KEY
├── sources.config.json              # Danh mục nguồn (autoDiscover.enabled = false)
│
├── specs/                           # Single Source of Truth (Spec-Driven SDLC)
│   ├── 01-intent.md
│   ├── 02-spec.md
│   ├── 03-implementation-plan.md
│   └── golden/
│
├── diagrams/                        # Kho Inline SVG theme-aware theo collection (viewBox <= 420)
│   └── <collection>/<diagram_id>.svg
│
├── db/                              # TẦNG 2A: Database Layer (Turso libSQL + Local SQLite Parity)
│   ├── schema.ts                    # Hằng SCHEMA_SQL inline (bắt buộc cho Vercel /var/task)
│   ├── schema.sql                   # Bản tham chiếu DDL (KHÔNG đọc bằng fs.readFileSync ở runtime)
│   ├── client.ts                    # Khởi tạo @libsql/client (file:./.local/techdocs.db hoặc libsql://)
│   ├── migrate.ts                   # Idempotent schema migration
│   └── repository.ts                # listCollections, getDoc, listDocsByCollection, applySyncBatch
│
├── compiler/                        # TẦNG 1: Local Content Compiler & Lifecycle CLI
│   ├── schemas.ts                   # Zod schemas
│   ├── scanner.ts                   # Safe Vault/NTFS Junction scanner + cycle guard
│   ├── lifecycle.ts                 # add, link (mklink /J), remove
│   ├── normalizer.ts                # Chuẩn hóa Obsidian Markdown & sửa dị thường PDF
│   ├── classifier.ts                # source-code | file-tree | terminal-block | ascii-diagram
│   ├── diagrams.ts                  # Nạp & kiểm định SVG
│   ├── markdown.ts                  # unified/remark/rehype + Shiki dual-theme + KaTeX + rehypeWrapTables
│   ├── validator.ts                 # Contract Gate
│   ├── sync.ts                      # Delta Sync Engine
│   └── cli.ts                       # Entry CLI
│
├── src/                             # TẦNG 2B & 3: Backend API + Custom Astro SSR Reader
│   ├── lib/
│   │   ├── auth.ts                  # Timing-safe Bearer SYNC_API_KEY verification
│   │   ├── categories.ts            # Taxonomy 2 cấp (category / subcategory)
│   │   ├── ensureMigrated.ts        # Shared SSR migration guard theo @libsql/client instance
│   │   ├── formatTitle.ts           # cleanDisplayTitle() — strip inline Markdown backticks
│   │   ├── tableLayout.ts           # Content-aware responsive table column sizing & scroll-edge affordance
│   │   └── vietnamese.ts            # Folding tiếng Việt
│   ├── styles/
│   │   ├── tokens.css               # 4 Anti-Halation themes (WCAG AA >= 4.5:1)
│   │   ├── reader.css               # Desktop shell, thin scrollbars, tables, callouts, terminal-head
│   │   └── mobile.css               # <= 820px drawer, theme popover, bottom bar, safe-area, 100dvh
│   ├── layouts/ReaderLayout.astro   # Base HTML + Anti-FOUC theme bootstrap + overlay/scroll-lock
│   ├── components/
│   │   ├── Topbar.astro             # Trái: nút ☰ + brand Desktop; Phải: [≡ Mục lục tablet-only] + nút Theme popover thống nhất
│   │   ├── Sidebar.astro            # Nút "Thư viện chính (/)" + badge tổng số bộ + mobile close head
│   │   ├── TocRight.astro           # Native .toc-right (> 1080px) + .toc-sheet (<= 1080px, không ô lọc)
│   │   ├── MobileBottomBar.astro    # 3 nút: ‹ Trước | ≡ Mục lục | Sau ›
│   │   └── CollectionCard.astro     # Thẻ bộ sưu tập trên /
│   └── pages/
│       ├── index.astro              # Trang chủ Thư viện chính (/)
│       ├── [collection]/index.astro # Mục lục bộ sưu tập
│       ├── [collection]/[slug].astro# Trang đọc bài viết (article SSR)
│       ├── standalone/[collection]/[slug].ts # Phục vụ mode: "standalone"
│       ├── 404.astro                # Trang dự phòng (.btn-back-home)
│       └── api/
│           ├── health.ts            # GET /api/health
│           ├── search.ts            # [DEPRECATED — chờ chốt giữ/xóa tại Gate v4.1]
│           └── sync/
│               ├── hashes.ts        # GET /api/sync/hashes (Bearer auth)
│               └── batch.ts         # POST /api/sync/batch (Bearer auth + Zod)
│
└── tests/                           # Vitest (Unit + Fixture + DB + API Integration)
```

---

## 2. Kiến trúc Định tuyến URL & Luồng Điều hướng

| Tuyến URL | Vai trò | Thành phần hiển thị |
| :--- | :--- | :--- |
| `/` | **Thư viện chính (Main Hub)** | Topbar (`☰` + Brand / 4 Themes), thẻ **"Đọc tiếp gần đây"** (`localStorage`), bộ lọc danh mục `role="group"` (khi `> 1` category) và lưới bộ sưu tập phân tầng 2 cấp (`category` / `subcategory`). **Không có nút hoặc hộp tìm kiếm.** |
| `/<collection>/` | **Mục lục Bộ sưu tập** | Breadcrumb `Thư viện chính / <category> / [<subcategory> /] <title>`, mô tả, sidebar có `allCollections` (badge tổng số bộ), và danh sách đánh số chương qua `cleanDisplayTitle()`. |
| `/<collection>/<slug>/` | **Trang đọc bài viết (`article`)** | Sidebar trái có nút `Thư viện chính (/)` + badge tổng số bộ + danh sách chương; mục lục bài viết hiển thị **native** trên Desktop (theo phương án A/B tại Gate v4.1) và Bottom Sheet 3 nút trên Mobile (**không có ô lọc mục lục**). |
| `/standalone/<collection>/<slug>` | **Trang HTML+SVG độc lập (`standalone`)** | Phục vụ tài liệu HTML+SVG có script tương tác riêng kèm header dẫn về `/` và đồng bộ `data-theme`. |
| `/404` | **Không tìm thấy trang** | Thông báo gọn kèm nút `.btn-back-home` quay về `/`. |

---

## 3. Lược đồ Cơ sở Dữ liệu Turso / libSQL (`db/schema.ts`)

### 3.1 Quy tắc đóng gói Vercel Serverless
- Runtime **bắt buộc** nạp DDL từ hằng `SCHEMA_SQL` trong `db/schema.ts`.
- **Nghiêm cấm** dùng `fs.readFileSync('db/schema.sql')` ở runtime vì gây lỗi `ENOENT` trong `/var/task` trên Vercel.

### 3.2 Parity Cục bộ & Production
- **Dev / Test cục bộ:** `TURSO_DATABASE_URL="file:./.local/techdocs.db"` (`TURSO_AUTH_TOKEN=""`).
- **Production (Vercel):** `TURSO_DATABASE_URL="libsql://<db-name>-<org>.turso.io"` + `TURSO_AUTH_TOKEN` + `SYNC_API_KEY`.

### 3.3 DDL hiện hành (`db/schema.ts`)

```sql
CREATE TABLE IF NOT EXISTS collections (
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
    id TEXT PRIMARY KEY,                      -- "<collection_id>/<slug>"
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
    search_ascii TEXT NOT NULL,               -- [Chờ chốt giữ/gỡ ở Gate v4.1]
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

-- [Chờ chốt giữ/gỡ ở Gate v4.1 khi loại bỏ tính năng tìm kiếm từ khóa]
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
```

---

## 4. Hợp đồng Backend API (`src/pages/api/*`)

| Endpoint | Method | Xác thực | Trạng thái v4.1 |
| :--- | :--- | :--- | :--- |
| `/api/health` | `GET` | Công khai | **Hoạt động** — trả `{ ok, schemaVersion, totalCollections, totalDocs, lastSyncAt }`. |
| `/api/sync/hashes` | `GET` | `Bearer SYNC_API_KEY` | **Hoạt động** — trả hash `collections` & `docs` phục vụ delta sync. |
| `/api/sync/batch` | `POST` | `Bearer SYNC_API_KEY` | **Hoạt động** — transaction nguyên tử Zod-validated (`<= 20` bài/request). |
| `/api/search` | `GET` | Công khai | **Loại bỏ khỏi UI** — chờ chốt tại Gate v4.1 giữ API nội bộ hay xóa endpoint + `docs_fts`. |

So sánh `SYNC_API_KEY` bắt buộc dùng `crypto.timingSafeEqual` trên chuỗi hash SHA-256 cố định độ dài; trả `401` khi thiếu/sai token, `503` khi chưa cấu hình secret.

---

## 5. Tầng 1 — Lifecycle & Content Compiler CLI (`compiler/`)

### 5.1 Bộ lệnh Quản trị Vòng đời Nội dung
- `docs:add`, `docs:link` (Windows NTFS Junction), `docs:remove`, `docs:validate`, `docs:sync`, `docs:sync --full`, `docs:audit`.

### 5.2 Quy tắc Chuẩn hóa (`normalizer.ts`), Phân loại (`classifier.ts`) & Bảng (`markdown.ts`)
1. **`normalizer.ts`:**
   - Loại bỏ YAML frontmatter, callout `[[wikilinks]]` trong 20 dòng đầu, bảng mục lục trích từ PDF (`stripTopPdfTocTable`), neo chết `#page-XX-0`, sửa `## include|define` trong code fence, chuẩn hóa tiêu đề tiếng Việt giữ nguyên `TECH_ACRONYMS`.
   - *Nợ dữ liệu hiện hữu:* ELDD `ch12_video_drivers` còn các dòng C preprocessor (`#define`, `include <...>`) lọt làm heading từ import PDF cũ — xử lý ở task compiler tách riêng + chạy lại `docs:sync --full`.
2. **`classifier.ts`:**
   - `SOURCE_CODE_LANGS` bao gồm ngôn ngữ lập trình, cấu hình và tài liệu (`markdown`, `md`, `mdx`, `capnp`, `proto`, `protobuf`, `ignore`, `no_run`, `compile_fail`, `should_panic`) để tránh rơi nhầm sang `ascii-diagram`.
   - Tách `source-code` (Shiki), `file-tree` (`.file-tree`), `terminal-block` (`.terminal-block` + `.terminal-head`), `ascii-diagram` (Inline SVG `viewBox width <= 420` hoặc `.ascii-diagram`).
3. **`markdown.ts` (`rehypeWrapTables`):**
   - Bọc mọi `<table>` vào `.table-wrap` kèm `<colgroup><col style="width: ...%" /></colgroup>` (giữ trọng số `0.5 * mean + 0.5 * p90` + sàn từ dài nhất).
   - Ở tầng client (`ReaderLayout.astro`), giữ fallback tự bọc `.prose table` chưa có `.table-wrap` cho các bản ghi DB cũ chưa re-sync.

---

## 6. Hợp đồng Canonical HTML (`docs.canonical_html`)

- **`mode: "article"`:** HTML fragment sạch bọc trong `<div class="canonical-article">` (không `<!DOCTYPE>`, `<html>`, `<head>`, `<body>`, `<script>`, `<iframe>`, `<style>`). Đúng 1 `<h1>`; mọi `<h2>`/`<h3>` có `id` duy nhất khớp `headings_json`.
- **Inline SVG:** Bắt buộc `viewBox="0 0 W H"` với `W <= 420`, dùng biến CSS theme (`--svg-*`, `--accent`, `--bg-card`), `<marker id="...">` duy nhất, thứ tự paint đảm bảo nhãn nền đặc che kín path mũi tên đi phía sau.
- **`mode: "standalone"`:** Lưu full HTML+SVG tương tác và phục vụ tại `/standalone/<collection>/<slug>`.

---

## 7. Giao diện, Design Tokens & Responsive Contract (`src/`)

- **4 Anti-Halation Themes (WCAG AA `>= 4.5:1`):**
  - `paper` (`#F7F4EC`, `--text-muted: #525962`, `--callout-warn-text: #9A4D00`, `--tok-comment: #5E5752`).
  - `light` (`#FCFCFD`, `--text-muted: #4B5563`, `--callout-warn-text: #9A4D00`, `--tok-comment: #525B68`).
  - `charcoal` (`#14161A`, `--text-muted: #8E97A6`, `--callout-warn-text: #FBBF24`, `--tok-comment: #858E9F`).
  - `navy` (`#151B26`, `--text-muted: #8C98AF`, `--callout-warn-text: #EBCB8B`, `--tok-comment: #8493AC`).
  - Thống nhất `--body-weight: 400`; chấm `.theme-dot` `10px` kèm viền inset tương phản.
  - **5 lớp màn hình (`tokens.css`):** Mobile `<= 820px` (`15.5px`), Tablet `821–1080px` (`16px`, sidebar `240px`), Laptop `1081–1360px` (`16.5px`, `260px / 74ch / 840px / 236px`), Desktop `1361–1679px` (`17.5px`, `296px / 76ch / 920px / 268px`), Wide `>= 1680px` (`18.5px`, `336px / 78ch / 1040px / 304px`, `.layout-shell` `max-width: 1920px`).
- **Anti-FOUC & ARIA:** Inline `<head>` script gán `data-theme` từ `localStorage.getItem('techdocs_theme') || 'paper'`; theme switcher dùng `aria-pressed` (pills), `aria-controls`, `role="menuitemradio"` / `aria-checked` (popover); filter bar trang chủ dùng `role="group"`.
- **CSS Layout & Sticky Contract:**
  - `html`, `body`, `.layout-shell` dùng `overflow-x: clip` (cấm `overflow-x: hidden`).
  - Custom thin scrollbar `6px` theo `--border-strong` cho `.sidebar-left`, bảng, code, terminal, file-tree, TOC.
  - `.prose table` & `.table-wrap`: hybrid content-aware sizing via `src/lib/tableLayout.ts` (`table-layout: fixed` + `--table-min-w` + `<colgroup>` cho bảng đều, giữ `table-layout: auto` + `data-table-irregular="true"` cho bảng có `colspan`/`rowspan`/ragged rows); fallback CSS theo `tr:first-child > :nth-child(3..6)` không phụ thuộc `<colgroup>`; `overflow-wrap: break-word; word-break: normal;` trên `th, td` (bỏ `white-space: nowrap` ở `td:first-child code`); chỉ báo cạnh cuộn ngang `data-scroll-left` / `data-scroll-right`.
  - `.terminal-header, .terminal-head`: `padding: 7px 14px`.
  - `.diagram-card { overflow: hidden; }`, `.diagram-stage { overflow-x: auto; }`.
  - `min-width: 0; overflow-wrap: break-word;` cho card/sidebar/collection/nav titles.
  - Mobile (`<= 820px`): `viewport-fit=cover`, `env(safe-area-inset-bottom, 0px)`, `100dvh`/`75dvh`; `.topbar` nền đục `97%`; nút `Đóng` trong `.sidebar-mobile-head`; không trùng nút TOC trên topbar.
  - **Overlay & Z-index:** `body.overlay-open { overflow: hidden }`, gắn `inert` khi drawer đóng; `.mobile-bottom-bar: 70`, `.topbar: 85`, `.progress-track: 86`, `.drawer-backdrop: 88`, mobile `.sidebar-left: 90`, `.toc-sheet: 95`.
- **Các thành phần UI đã chốt v4.1:**
  - **Theme Switcher:** Dùng thống nhất 1 nút `#btn-theme-trigger` mở `#theme-popover` (`role="menu"` / `role="menuitemradio"`) ở **mọi viewport** (đã loại bỏ `.theme-pills`).
  - **Mục lục bài viết:** `.toc-right` hiển thị **native** ở `> 1080px` (`.layout-shell` `max-width: 1920px`, thin scrollbar `6px`); ở `821px–1080px` dùng nút `#btn-desktop-toc.tablet-only` mở `#toc-sheet`; ở `<= 820px` dùng `.mobile-bottom-bar` mở `#toc-sheet` bottom sheet.
  - **Đã loại bỏ khỏi UI:** `SearchModal.astro`, `#btn-search-open`, `#btn-hub-search`, phím tắt `Ctrl+K`, và `#toc-filter-input` (giữ `/api/search` & `docs_fts` ở backend).
- **HTTP Edge Cache:** `Cache-Control: public, s-maxage=30, stale-while-revalidate=300` cho các route đọc SSR.

---

## 8. Ma trận Kiểm thử & Guardrails

1. `npm run typecheck`: `tsc --noEmit && astro check` (`0` lỗi, đặt `ASTRO_TELEMETRY_DISABLED=1` trong môi trường hạn chế).
2. `npm run lint`: `biome lint .` (`0` lỗi).
3. `npm test` (`vitest run`): `8/8` test suites pass (`tests/scanner.test.ts` cần quyền đọc NTFS junctions ngoài sandbox nếu bị `EPERM`).
4. `npm run build`: `astro build` (`@astrojs/vercel`) hoàn tất `0` lỗi.
5. **Multi-Agent Code Review & Visual QA (`techdocs-code-review` + `techdocs-visual-qa`):**
   - Kiểm định `cdp_audit.mjs` / `chrome_devtools` MCP trên **4 viewport** (`1920×1080`, `1440×900`, `960×800`, `360×800`).
   - Quét `nestedScrollbars`, `layoutBalance`, `tableAudit` (mọi `.prose table`), `svgAudit`, `codeAndMathAudit`, `0` console error / exception / HTTP `>= 400`, xác nhận không còn UI search/filter TOC dư thừa.

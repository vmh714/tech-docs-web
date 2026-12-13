# 02 — System Architecture & Technical Specification (v4 · A + C)

> **Trạng thái:** Chờ phê duyệt tại **Human Gate #2**  
> **Căn cứ:** [AGENTS.md](../AGENTS.md) và [01-intent.md](./01-intent.md)

---

## 1. Tổng quan Kiến trúc A + C & Cấu trúc Repository

Hệ thống vận hành theo mô hình **One-Way Local Sync (A + C)**: toàn bộ việc viết/sửa tài liệu diễn ra tự nhiên trên **Obsidian Vault cục bộ**; **Local Compiler & Lifecycle CLI** biên dịch sang Canonical HTML, kiểm định hợp đồng và đẩy phần thay đổi (Delta theo SHA-256) qua **Backend Sync API** vào **Turso (libSQL + FTS5)**; **Astro SSR trên Vercel** đọc dữ liệu từ DB kèm HTTP Edge Cache nên cập nhật nội dung chỉ mất **1–2 giây** mà không cần commit HTML sinh ra vào Git.

```text
tech_docs_web/
├── AGENTS.md                        # Context Root & Hard Guardrails
├── package.json                     # Scripts: docs:add, docs:link, docs:remove, docs:sync, docs:validate, test, lint, build
├── tsconfig.json                    # TypeScript strict mode
├── biome.json                       # Formatter (Allman brace cho TS/JS/CSS) & Linter
├── vitest.config.ts                 # Test runner cho Compiler, DB & API tests
├── astro.config.mjs                 # output: "server", adapter: @astrojs/vercel
├── vercel.json                      # Edge Cache headers cho static assets & API
├── .env.example                     # TURSO_DATABASE_URL, TURSO_AUTH_TOKEN, SYNC_API_KEY
├── sources.config.json              # Danh mục nguồn Obsidian Vault (Zod-validated)
│
├── specs/                           # Single Source of Truth (Spec-Driven SDLC)
│   ├── 01-intent.md
│   ├── 02-spec.md
│   ├── 03-implementation-plan.md
│   └── golden/                      # Cặp mẫu đối chiếu được duyệt tại Gate #1
│
├── diagrams/                        # Kho Inline SVG theme-aware tuyển chọn theo collection
│   └── <collection>/<diagram_id>.svg
│
├── db/                              # TẦNG 2A: Database Layer (Turso libSQL + Local SQLite Parity)
│   ├── schema.sql                   # DDL: collections, docs, docs_fts (FTS5), sync_meta
│   ├── client.ts                    # Khởi tạo @libsql/client (file:./.local/techdocs.db hoặc libsql://)
│   ├── migrate.ts                   # Idempotent schema migration & FTS5 setup
│   └── repository.ts                # Queries: listCollections, getDoc, searchDocs (FTS5), applySyncBatch
│
├── compiler/                        # TẦNG 1: Local Content Compiler & Lifecycle CLI
│   ├── schemas.ts                   # Zod schemas cho SourcesConfig, SyncBatchPayload, DocPayload
│   ├── scanner.ts                   # Quét tệp an toàn (hỗ trợ Windows NTFS Junction + cycle guard)
│   ├── lifecycle.ts                 # Quản lý sources.config.json: add, link (mklink /J), remove
│   ├── normalizer.ts                # Chuẩn hóa Obsidian Markdown & sửa dị thường PDF
│   ├── classifier.ts                # Phân loại fenced blocks: source-code | file-tree | terminal | ascii-diagram
│   ├── diagrams.ts                  # Nạp & kiểm định SVG từ diagrams/ (viewBox <= 420)
│   ├── markdown.ts                  # unified/remark/rehype + Shiki dual-theme + KaTeX -> Canonical HTML
│   ├── validator.ts                 # Contract Gate: kiểm tra DOM sạch, broken links, SVG viewBox
│   ├── sync.ts                      # Delta Sync Engine (GET /api/sync/hashes + POST /api/sync/batch hoặc DB trực tiếp)
│   └── cli.ts                       # Entry CLI
│
├── src/                             # TẦNG 2B & 3: Backend API + Custom Astro SSR Reader
│   ├── lib/vietnamese.ts            # Folding tiếng Việt (NFC, đ/Đ -> d, strip diacritics)
│   ├── styles/
│   │   ├── tokens.css               # 4 Anti-Halation themes (paper, light, charcoal, navy)
│   │   ├── reader.css               # 3 cột Desktop, measure 68ch, SVG cards, code/callout/tree/terminal
│   │   └── mobile.css               # <= 820px drawer, theme popover, bottom bar 3 nút, TOC sheet
│   ├── layouts/ReaderLayout.astro   # Base HTML + Anti-FOUC inline theme script + Search Modal
│   ├── components/
│   │   ├── Topbar.astro             # Trái: nút ☰ (+ brand desktop); Phải: 4 themes / popover
│   │   ├── Sidebar.astro            # Nút "Thư viện chính (/)" ở đầu menu + danh sách chương
│   │   ├── TocRight.astro           # Sticky Scroll-Spy TOC (Desktop) + TOC Bottom Sheet (Mobile)
│   │   ├── MobileBottomBar.astro    # 3 nút: ‹ Trước | Mục lục | Sau ›
│   │   ├── SearchModal.astro        # Hộp tìm kiếm gọi GET /api/search (Cmd/Ctrl + K)
│   │   └── CollectionCard.astro     # Thẻ bộ sưu tập trên Trang chủ (/)
│   └── pages/
│       ├── index.astro              # Trang chủ Thư viện chính (/)
│       ├── [collection]/index.astro # Mục lục chi tiết từng bộ sưu tập
│       ├── [collection]/[slug].astro# Trang đọc bài viết (article SSR)
│       ├── standalone/[collection]/[slug].ts # Phục vụ nguyên bản tài liệu mode: "standalone"
│       ├── 404.astro                # Trang dự phòng về /
│       └── api/
│           ├── health.ts            # GET /api/health
│           ├── search.ts            # GET /api/search
│           └── sync/
│               ├── hashes.ts        # GET /api/sync/hashes (Bearer auth)
│               └── batch.ts         # POST /api/sync/batch (Bearer auth + Zod)
│
└── tests/                           # Bộ kiểm thử Vitest (Unit + Fixture + DB + API Integration)
```

---

## 2. Kiến trúc Định tuyến URL & Luồng Điều hướng

| Tuyến URL | Vai trò | Thành phần hiển thị |
| :--- | :--- | :--- |
| `/` | **Thư viện chính (Main Hub)** | Topbar (`☰` / Theme), nút mở tìm kiếm FTS5 (`Cmd/Ctrl + K`), thẻ **"Đọc tiếp gần đây"** (đọc từ `localStorage`), và lưới các bộ sưu tập lấy từ Turso DB (icon, tag, tên, mô tả, số chương). |
| `/<collection>/` | **Mục lục Bộ sưu tập** | Breadcrumb `Thư viện chính / <Bộ sưu tập>`, mô tả, và danh sách đánh số toàn bộ chương (liên kết tới `/<collection>/<slug>/` hoặc `/standalone/<collection>/<slug>`). |
| `/<collection>/<slug>/` | **Trang đọc bài viết (`article`)** | Bố cục 3 cột Desktop / 1 cột Mobile. Mở menu (`☰`) hiển thị nút **`Thư viện chính` (`/`)** ở dòng đầu tiên, tiếp đến hộp tên bộ sưu tập (bấm vào dẫn về `/<collection>/`) và danh sách chương. |
| `/standalone/<collection>/<slug>` | **Trang HTML+SVG độc lập (`standalone`)** | Phục vụ tài liệu HTML+SVG có script tương tác riêng từ `00_Knowledge_Web`, tiêm dải header tối giản dẫn về `/` và đồng bộ `data-theme` từ `localStorage`. |
| `/404` | **Không tìm thấy trang** | Thông báo gọn kèm nút quay về `/`. |

---

## 3. Lược đồ Cơ sở Dữ liệu Turso / libSQL (`db/schema.sql`)

### 3.1 Parities Cục bộ & Production

- **Dev / Test cục bộ:** `TURSO_DATABASE_URL="file:./.local/techdocs.db"` (chạy hoàn toàn offline, không cần kết nối mạng hay tài khoản cloud khi viết test và kiểm tra giao diện).
- **Production (Vercel):** `TURSO_DATABASE_URL="libsql://<db-name>-<org>.turso.io"` + `TURSO_AUTH_TOKEN` + `SYNC_API_KEY`.

### 3.2 DDL chuẩn (`db/schema.sql`)

```sql
CREATE TABLE IF NOT EXISTS collections (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    icon TEXT NOT NULL,
    tag TEXT NOT NULL,
    description TEXT NOT NULL,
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
    canonical_html TEXT NOT NULL,             -- Fragment HTML (article) hoặc Full HTML (standalone)
    headings_json TEXT NOT NULL,              -- JSON array của TocHeading[]
    plain_text TEXT NOT NULL,                 -- Văn bản sạch phục vụ FTS5 & snippet
    search_ascii TEXT NOT NULL,               -- Văn bản đã bỏ dấu tiếng Việt (đ -> d)
    source_rel_path TEXT NOT NULL,
    content_hash TEXT NOT NULL,               -- SHA-256 của đầu vào chuẩn hóa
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
```

### 3.3 Chuẩn hóa Tìm kiếm Tiếng Việt (`src/lib/vietnamese.ts`)

Hàm `normalizeVietnameseSearchText(input: string): string` được dùng đồng nhất ở cả **Tầng 1 (lúc biên dịch `search_ascii`)** và **Tầng 2 (`/api/search` lúc parse từ khóa `q`)**:
1. `input.normalize('NFC')`
2. Thay `đ -> d`, `Đ -> D`
3. `.normalize('NFD').replace(/[\u0300-\u036f]/g, '')`
4. `.toLowerCase().replace(/\s+/g, ' ').trim()`

Nhờ đó tìm `"lap trinh mang"` hay `"lập trình mạng"` hoặc `"dieu khien"` đều khớp chính xác trong SQLite FTS5.

---

## 4. Hợp đồng Backend API (`src/pages/api/*`)

| Endpoint | Method | Xác thực | Đầu vào / Đầu ra |
| :--- | :--- | :--- | :--- |
| `/api/health` | `GET` | Công khai | Trả JSON `{ ok: true, schemaVersion: 1, totalCollections, totalDocs, lastSyncAt }`. |
| `/api/sync/hashes` | `GET` | `Authorization: Bearer <SYNC_API_KEY>` | Trả JSON `{ collections: Record<string, string>, docs: Record<string, string> }` chứa `config_hash` và `content_hash` hiện có trên DB để CLI tính Delta. |
| `/api/sync/batch` | `POST` | `Authorization: Bearer <SYNC_API_KEY>` | Nhận payload Zod-validated `{ collections, upsertDocs, deleteDocIds, syncTimestamp }`. Thực thi **1 transaction nguyên tử** cập nhật `collections`, `docs`, `docs_fts`, xóa `deleteDocIds` và cập nhật `sync_meta`. Trả `{ ok: true, upserted, deleted, durationMs }`. |
| `/api/search` | `GET` | Công khai | Query `?q=...&collection=...&limit=20`. Thực thi truy vấn FTS5 trên `docs_fts` trả về `{ query, results: [{ docId, collectionId, collectionTag, slug, title, snippet, url }] }`. |

**Quy tắc bảo mật API:**
- So sánh `SYNC_API_KEY` bằng `crypto.timingSafeEqual` trên chuỗi đã hash SHA-256 cố định độ dài; trả `401 Unauthorized` nếu thiếu hoặc sai token, `503` nếu server chưa cấu hình `SYNC_API_KEY`.
- Giới hạn payload batch tối đa (khuyến nghị chia chunk 20 bài/request từ CLI để không chạm giới hạn kích thước request body 4.5MB của Vercel Serverless Functions).

---

## 5. Tầng 1 — Lifecycle & Content Compiler CLI (`compiler/`)

### 5.1 Bộ lệnh Quản trị Vòng đời Nội dung

| Lệnh CLI | Chức năng |
| :--- | :--- |
| `npm run docs:add -- --id <id> --dir <vault_rel_dir> --title "..." --tag "..." --sort <chapter\|numeric\|alpha>` | Đăng ký thêm bộ tài liệu mới vào `sources.config.json` (có kiểm tra trùng ID & đường dẫn tồn tại). |
| `npm run docs:link -- --target <external_abs_dir> --name <slug> --title "..."` | Tạo Windows NTFS Junction vào `00_Knowledge_Web/<slug>` bằng `cmd /c mklink /J` (không cần Admin) hoặc đăng ký trực tiếp vào `sources.config.json`. |
| `npm run docs:remove -- --id <id>` | Gỡ bộ sưu tập khỏi `sources.config.json` (lần `docs:sync` kế tiếp sẽ tự động xóa sạch tài liệu thuộc bộ đó trên DB). |
| `npm run docs:validate` | Biên dịch giả lập trong bộ nhớ (in-memory), kiểm định Zod Schema, kiểm tra broken links, broken fences và SVG `viewBox <= 420` (không ghi DB). |
| `npm run docs:sync` | **Delta Sync:** Đọc Vault → so `content_hash` với `/api/sync/hashes` (hoặc DB local nếu `--local`) → chỉ biên dịch & đẩy các bài thêm/sửa và xóa các bài đã gỡ, chia batch `<= 20` bài/request. |
| `npm run docs:sync -- --full` | Tái tạo 100% toàn bộ `collections`, `docs` và `docs_fts` từ Obsidian Vault. |
| `npm run docs:audit` | Báo cáo thống kê từng collection: tổng số bài, số bài còn `asciiPendingCount > 0`, số fence lỗi `brokenFenceCount > 0`. |

### 5.2 Quy tắc Chuẩn hóa (`normalizer.ts`) & Phân loại (`classifier.ts`)

1. **`normalizer.ts`:**
   - Xóa YAML frontmatter (`--- ... ---` ở đầu tệp: `tags`, `aliases`, metadata tìm kiếm Obsidian).
   - Xóa callout điều hướng `[[wikilink]]` ở đầu tệp (`> [!INFO] Liên kết Lộ trình`, `> [!NOTE] Mục lục...`).
   - Xóa bảng mục lục kèm số trang in trích xuất từ PDF đầu chương (ELDD).
   - Gỡ neo chết `#page-XX-0` về text sạch (TLPI).
   - Phát hiện heading giả `## include <...>` hoặc số lượng fence ` ``` ` lẻ để cảnh báo qua `brokenFenceCount`.
   - Chuẩn hóa H1: xóa emoji đầu dòng và tiền tố khóa học (`Khóa học C++:`, `BÀI GIẢNG NN:`), chuyển ALL-CAPS sang Title Case thông minh nhưng bảo toàn acronyms kỹ thuật (`API`, `CPU`, `DMA`, `ECU`, `ELF`, `FFI`, `GCC`, `GDB`, `HAL`, `IPC`, `MCU`, `OS`, `POSIX`, `RAII`, `RTOS`, `STM32`, `TCP/IP`, `UART`, `USB`, `UTF-8`...).
2. **`classifier.ts` (Phân tách nội dung khỏi `<pre><code>`):**
   - `source-code`: ngôn ngữ thuộc whitelist mã nguồn thực thụ (`c`, `cpp`, `c++`, `h`, `hpp`, `rust`, `rs`, `python`, `py`, `bash`, `sh`, `zsh`, `powershell`, `toml`, `cmake`, `makefile`, `json`, `yaml`, `yml`, `asm`, `sql`, `ts`, `js`, `html`, `css`, `xml`, `diff`) và không chứa box-drawing characters → render bằng **Shiki dual-theme** trong `<div class="code-block">` (header tối giản, nút Copy, không 3 chấm macOS giả).
   - `file-tree`: chứa `├──`, `└──`, `│   ` → `<div class="file-tree">`.
   - `terminal-block`: nhãn `console`/`shell-session`/`output` hoặc khớp prompt `% `, `root# `, `$ `, `Linux version ` → `<div class="terminal-block">`.
   - `ascii-diagram`: chứa box-drawing (`┌┐└┘─│╔╗╚╝`, `+---+`) hoặc directive `:::diagram{id="..." title="..."}` → tra `diagrams/<col>/<id>.svg` (nhúng Inline SVG `viewBox <= 420` nếu có; nếu chưa vẽ thì render `<figure class="ascii-diagram">` và tăng `asciiPendingCount`).

---

## 6. Hợp đồng Canonical HTML (`docs.canonical_html`)

- **Chế độ `mode: "article"`:**
  - Là HTML fragment sạch bọc trong `<div class="canonical-article">` (tuyệt đối không có `<!DOCTYPE>`, `<html>`, `<head>`, `<body>`, `<script>`, `<iframe>`, `<style>`).
  - Có đúng 1 `<h1>`; mọi `<h2>`/`<h3>` đều có `id` duy nhất khớp `headings_json`.
  - Không rò rỉ YAML Obsidian, `[[wikilink]]` thô, hay dòng `~N phút đọc`.
  - Mọi `<svg>` nhúng bên trong bắt buộc có `viewBox="0 0 W H"` với `W <= 420` và dùng biến CSS theme (`var(--accent)`, `var(--text-primary)`...).
- **Chế độ `mode: "standalone"`:**
  - Dành riêng cho tài liệu HTML+SVG có `<script>` tương tác độc lập trong `00_Knowledge_Web`; lưu full HTML trong `docs.canonical_html` và phục vụ tại `/standalone/<collection>/<slug>` kèm thanh quay về `/` và đồng bộ `data-theme`.

---

## 7. Giao diện, Design Tokens & HTTP Caching (`src/`)

- **4 Anti-Halation Themes:** `paper` (`#F7F4EC`), `light` (`#FCFCFD`), `charcoal` (`#14161A`, `--body-weight: 380`), `navy` (`#151B26`, `--body-weight: 380`), khớp 100% bảng màu đã chốt ở [02_ownership_borrowing_slices.preview.html](./golden/02_ownership_borrowing_slices.preview.html).
- **Anti-FOUC:** Script inline đồng bộ trong `<head>` gán `data-theme` từ `localStorage.getItem('techdocs_theme') || 'paper'` trước khi trình duyệt render frame đầu.
- **Navigation tối giản:**
  - Topbar: Trái chỉ có icon `☰` (mở drawer trên Mobile, bật/tắt Focus Mode trên Desktop); Phải là 4 theme pills (Desktop) hoặc nút theme gọn mở popover (Mobile).
  - Đầu Sidebar: Luôn có liên kết nổi bật **`Thư viện chính` (`/`)** ở dòng trên cùng.
  - Mobile (`<= 820px`): Bottom Bar 3 nút (`‹ Trước` | `Mục lục` Bottom Sheet | `Sau ›`), `0px` overflow ngang trên viewport `360px`.
- **HTTP Edge Cache (Vercel CDN):** Các route đọc (`/`, `/[collection]/`, `/[collection]/[slug]/`) trả header `Cache-Control: public, s-maxage=30, stale-while-revalidate=300` giúp tốc độ mở trang gần như ngang static CDN nhưng vẫn phản ánh bài cập nhật mới chỉ sau vài giây.

---

## 8. Ma trận Kiểm thử & Guardrails

1. `npm run typecheck`: `tsc --noEmit` + `astro check` (`0` lỗi).
2. `npm run lint`: `biome check .` (`0` lỗi/warning).
3. `npm run test` (`vitest run`):
   - Unit tests: `scanner.test.ts`, `normalizer.test.ts`, `classifier.test.ts`, `markdown.test.ts`, `validator.test.ts`, `vietnamese.test.ts`.
   - DB & API Integration tests trên SQLite cục bộ thực (`file:./.local/test-*.db`): kiểm tra migration, upsert delta, FTS5 tiếng Việt có dấu & không dấu, `401` khi thiếu/sai `SYNC_API_KEY`, và transaction rollback khi payload lỗi.
4. `npm run docs:validate`: Xác minh toàn bộ 7 bộ nguồn Obsidian thực tế (`0` broken links, `100%` pass Zod & Canonical HTML Contract).
5. `npm run build`: `astro build` (Vercel SSR bundle) thành công `0` lỗi.

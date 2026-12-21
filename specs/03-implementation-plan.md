# 03 — Implementation Plan (Atomic Tasks · v4.1)

> **Trạng thái:** `T1`–`T12` đã hoàn tất và vượt qua Round 3 Verification (`APPROVE`).  
> **Căn cứ:** [02-spec.md](./02-spec.md), [01-intent.md](./01-intent.md) và [AGENTS.md](../AGENTS.md)

---

## Giai đoạn nền tảng v4 (`T1`–`T9`) — Đã hoàn tất

| Task | Tên tác vụ | Trạng thái |
| :--- | :--- | :---: |
| `T1` | Bootstrap Workspace, Guardrails, `sources.config.json` & `.env.example` | **DONE** |
| `T2` | Turso/SQLite Layer (`db/schema.ts`, `client.ts`, `migrate.ts`, `repository.ts`, `vietnamese.ts`) | **DONE** |
| `T3` | Zod Schemas, Safe Vault/Junction Scanner & Lifecycle CLI (`add`, `link`, `remove`) | **DONE** |
| `T4` | Obsidian Normalizer & Fenced-Block Semantic Classifier | **DONE** |
| `T5` | AST Compiler, SVG Registry, Validator & Delta Sync CLI (`sync`, `validate`, `audit`) | **DONE** |
| `T6` | Backend API Endpoints (`/api/health`, `/api/sync/hashes`, `/api/sync/batch`, `/api/search`) | **DONE** |
| `T7` | Custom Astro Design System, Theme Engine, Nav Shell & Responsive CSS | **DONE** |
| `T8` | SSR Routes (`/`, `/[col]/`, `/[col]/[slug]/`, `/standalone/...`), Full Local Sync & Visual Audit | **DONE** |
| `T9` | Vercel Config, Tài liệu Vận hành (`README.md`) & Sync Skill | **DONE** |

---

## Giai đoạn chỉnh sửa & tinh gọn v4.1 (`T10`–`T12`) — Đã hoàn tất

Các quyết định đã chốt: (1) Theme Switcher dạng nút gọn mở list popover trên cả Desktop & Mobile; (2) Mục lục Desktop (`> 1080px`) hiển thị **native** `.toc-right` sát biên (`max-width: min(1680px, 100%)`), `821–1080px` dùng nút `.tablet-only`, `<= 820px` giữ bottom bar 3 nút; (3) Loại bỏ `#toc-filter-input` và toàn bộ UI tìm kiếm (giữ `/api/search` & `docs_fts` ở backend).

| Task | Tên tác vụ | Phạm vi tệp dự kiến | Cổng xác minh (Done Gate) |
| :--- | :--- | :--- | :--- |
| `T10` | **Loại bỏ hoàn toàn tính năng lọc mục lục** | `src/components/TocRight.astro`, `src/layouts/ReaderLayout.astro`, `src/styles/reader.css` | Gỡ `#toc-filter-input`, `.toc-filter-wrap`, `.toc-empty-filter` và listener JS liên quan; `typecheck` + `lint` pass |
| `T11` | **Loại bỏ tính năng tìm kiếm từ khóa toàn văn** | `src/components/SearchModal.astro` (xóa), `src/components/Topbar.astro`, `src/layouts/ReaderLayout.astro`, `src/pages/index.astro`, `src/pages/[collection]/*.astro`, `src/styles/reader.css`, `src/styles/mobile.css` *(+ `src/pages/api/search.ts`, `db/schema.ts`, `db/repository.ts`, `tests/api.test.ts` nếu chọn Phương án 2)* | `0` tham chiếu tới `SearchModal`, `#btn-search-open`, `#btn-hub-search`, `Ctrl+K`; `typecheck` + `lint` + `vitest` pass |
| `T12` | **Chuyển Mục lục Desktop về hiển thị Native & Re-verify 4 viewports** | `src/components/TocRight.astro`, `src/components/Topbar.astro`, `src/layouts/ReaderLayout.astro`, `src/styles/reader.css`, `src/styles/mobile.css`, `.agents/skills/techdocs-visual-qa/scripts/cdp_audit.mjs` | TOC Desktop hiển thị sẵn ngay khi mở bài (theo Phương án A hoặc B), không vùng chết `821–1080px`, `0` lỗi gãy từ bảng, `0` scrollbar `>= 15px` giữa trang, `typecheck=0`, `lint=0`, `build=0`, `vitest` pass, `techdocs-reviewer` APPROVE & ảnh chụp `1920/1440/960/360` đạt yêu cầu |

### Backlog kỹ thuật tách riêng (ngoài UI v4.1)
- Chuẩn hóa bộ lọc C preprocessor (`#define`, `include <...>`) trong `compiler/normalizer.ts` cho sách import PDF (ELDD `ch12`) và đồng bộ lại `docs:sync --full`.
- Chuyển đổi các `asciiPending` còn tồn đọng (`cpp_slide`, `tlpi`, `eldd`, `ldd3`, `cpp`) sang Inline SVG.
- Thay thế selector `:has(> colgroup)` bằng class tĩnh song song trên bảng (theo `AGENTS.md` §6.4).
- Viết lại `compileHtmlSource()` bằng `rehype-parse` thay regex.
- Khử cảnh báo KaTeX tiếng Việt `[unknownSymbol]` / `[unicodeTextInMathMode]`.

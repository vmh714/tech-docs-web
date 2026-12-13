# 03 — Implementation Plan (Atomic Tasks · A + C)

> **Trạng thái:** Chờ phê duyệt tại **Human Gate #2**  
> **Căn cứ:** [02-spec.md](./02-spec.md) và [AGENTS.md](../AGENTS.md)

Kế hoạch chia toàn bộ phạm vi MVP v1 (Kiến trúc **A + C: One-Way Local Sync → Backend Sync API → Turso libSQL/FTS5 → Astro SSR**) thành **9 Atomic Tasks (`T1`–`T9`)** độc lập, phân tầng model theo nguyên tắc **Cost-Aware Orchestration**, chỉ mở task kế tiếp khi toàn bộ cổng kiểm thử tự động của task hiện tại vượt qua.

---

## Bảng tổng quan phân tầng thực thi

| Task | Tên tác vụ | Model Tier | Cổng xác minh (Done Gate) |
| :--- | :--- | :--- | :--- |
| `T1` | Bootstrap Workspace, Guardrails, `sources.config.json` & `.env.example` | Execution (`flash`) | `tsc --noEmit` + `biome check` + `vitest run` pass |
| `T2` | Turso/SQLite Layer (`schema.sql`, `client.ts`, `migrate.ts`, `repository.ts`, `vietnamese.ts`) | Execution (`flash`) | Vitest SQLite tests: migration, batch upsert, FTS5 tiếng Việt |
| `T3` | Zod Schemas, Safe Vault/Junction Scanner & Lifecycle CLI (`add`, `link`, `remove`) | Execution (`flash`) | Unit tests cho schema, NTFS Junction cycle guard & config ops |
| `T4` | Obsidian Normalizer & Fenced-Block Semantic Classifier | Execution (`flash`) | Fixture tests trên mẫu thực tế TLPI, ELDD, LDD3, Rust |
| `T5` | AST Compiler, SVG Registry, Validator & Delta Sync CLI (`sync`, `validate`, `audit`) | Execution (`flash`) + Review | Integration tests + Golden SVG diff + `docs:validate` pass |
| `T6` | Backend API Endpoints (`/api/health`, `/api/sync/hashes`, `/api/sync/batch`, `/api/search`) | Execution (`flash`) | API integration tests: timing-safe auth `401`, Zod `400`, FTS5 search |
| `T7` | Custom Astro Design System, Theme Engine, Nav Shell & Search Modal | Execution (`flash`) | `astro check` + `biome check` pass, xác minh nút `Thư viện chính` |
| `T8` | SSR Routes (`/`, `/[col]/`, `/[col]/[slug]/`, `/standalone/...`), Full Local Sync & Visual Audit | Orchestrator + Browser | `docs:sync --full` local SQLite + `astro build` + `0px` overflow `360px` |
| `T9` | Vercel Config, Hướng dẫn Turso Setup trong `README.md` & Sync Skill | Execution (`flash`) | Full CI (`typecheck` + `lint` + `test` + `docs:validate` + `build`) 100% pass |

---

## Chi tiết từng Atomic Task

### `T1`: Bootstrap Workspace, Guardrails & Cấu hình nền tảng
- **Phạm vi tệp:** `package.json`, `tsconfig.json`, `biome.json`, `vitest.config.ts`, `astro.config.mjs`, `.env.example`, `sources.config.json`.
- **Đầu vào:** Danh sách 7 nguồn trong [01-intent.md](./01-intent.md) và stack trong [02-spec.md](./02-spec.md).
- **Đầu ra:** Khởi tạo dự án cài `astro`, `@astrojs/vercel`, `@libsql/client`, `unified`, `remark-*`, `rehype-*`, `shiki`, `zod`, `vitest`, `@biomejs/biome`, `typescript`; thiết lập đầy đủ scripts (`docs:add`, `docs:link`, `docs:remove`, `docs:validate`, `docs:sync`, `docs:audit`, `typecheck`, `lint`, `test`, `build`).
- **Verification Gate:** `npm run typecheck`, `npm run lint`, `npm run test` (smoke test) exit `0`.

### `T2`: Database Layer & Vietnamese FTS5 Folding
- **Phạm vi tệp:** `db/schema.sql`, `db/client.ts`, `db/migrate.ts`, `db/repository.ts`, `src/lib/vietnamese.ts`, `tests/repository.test.ts`.
- **Đầu vào:** DDL và quy tắc `normalizeVietnameseSearchText` ở [02-spec.md](./02-spec.md) mục 3.
- **Đầu ra:** Kết nối `@libsql/client` dùng chung cho `file:./.local/techdocs.db` (dev/test) và `libsql://` (prod); migration idempotent; transaction `applySyncBatch` cập nhật đồng bộ `collections`, `docs`, `docs_fts`; hàm `searchDocs` hỗ trợ tìm có dấu & bỏ dấu (`đ/Đ -> d`).
- **Verification Gate:** Vitest chạy trên file SQLite tạm vượt qua toàn bộ ca kiểm thử migration, delta upsert, xóa doc cascade FTS, và tìm kiếm tiếng Việt.

### `T3`: Zod Schemas, Safe Scanner & Lifecycle Config Commands
- **Phạm vi tệp:** `compiler/schemas.ts`, `compiler/scanner.ts`, `compiler/lifecycle.ts`, `tests/scanner.test.ts`.
- **Đầu vào:** Schema mục 3 [02-spec.md](./02-spec.md) và quy tắc `add/link/remove` mục 5.1.
- **Đầu ra:** `SourcesConfigSchema`, `SyncBatchPayloadSchema`, `scanCollections()` có cycle detection khi đi qua NTFS Junction, sắp xếp `chapter | numeric | alpha`, auto-discover `00_Knowledge_Web`, và các lệnh sửa `sources.config.json` an toàn.
- **Verification Gate:** Unit tests phủ symlink vòng lặp, `skipFiles`, `extraFiles` (`learn_summary.md`), và lifecycle add/remove.

### `T4`: Obsidian Normalizer & Fenced-Block Semantic Classifier
- **Phạm vi tệp:** `compiler/normalizer.ts`, `compiler/classifier.ts`, `tests/normalizer.test.ts`, `tests/classifier.test.ts`.
- **Đầu vào:** Quy tắc mục 5.2 [02-spec.md](./02-spec.md) và mẫu chuẩn [02_ownership_borrowing_slices.standardized.md](./golden/02_ownership_borrowing_slices.standardized.md).
- **Đầu ra:** Xóa sạch YAML Obsidian, callout `[[wikilink]]`, bảng mục lục trang PDF ELDD, anchor chết `#page-XX-0`; phát hiện fence gãy; phân loại chính xác 4 loại khối (`source-code`, `file-tree`, `terminal-block`, `ascii-diagram`).
- **Verification Gate:** Bộ unit tests chạy trên đoạn trích thực tế từ TLPI, ELDD, LDD3, C++ và Rust đạt `100%` pass.

### `T5`: AST Compiler, SVG Registry, Validator & Delta Sync CLI
- **Phạm vi tệp:** `compiler/diagrams.ts`, `compiler/markdown.ts`, `compiler/validator.ts`, `compiler/sync.ts`, `compiler/cli.ts`, `diagrams/rust/string-stack-heap-move.svg`, `diagrams/rust/slice-fat-pointer-buffer.svg`, `tests/compiler.test.ts`.
- **Đầu vào:** Hợp đồng Canonical HTML mục 6 [02-spec.md](./02-spec.md) và 2 SVG chuẩn từ Golden Sample v2.
- **Đầu ra:** Pipeline `unified/remark/rehype` + `shiki` dual-theme + `rehype-katex` + Obsidian callouts + internal doc link resolver + `:::diagram{...}`; `validator.ts` chặn tag cấm, link gãy và SVG `viewBox > 420`; `sync.ts` hỗ trợ cả `--local` (ghi thẳng local SQLite) và remote (`GET /api/sync/hashes` + chunked `POST /api/sync/batch`).
- **Verification Gate:** Biên dịch `02_Ownership_Borrowing_Slices.md`, pass 100% Contract Tests + `npm run docs:validate` trên toàn bộ Vault.

### `T6`: Backend API Endpoints (`/api/*`)
- **Phạm vi tệp:** `src/pages/api/health.ts`, `src/pages/api/sync/hashes.ts`, `src/pages/api/sync/batch.ts`, `src/pages/api/search.ts`, `src/lib/auth.ts`, `tests/api.test.ts`.
- **Đầu vào:** Hợp đồng API mục 4 [02-spec.md](./02-spec.md).
- **Đầu ra:** Timing-safe Bearer Auth cho `/api/sync/*`, Zod validation trả `400` khi sai schema, thực thi transaction atomic qua `db/repository.ts`, và endpoint `/api/search` trả kết quả FTS5 kèm snippet sạch.
- **Verification Gate:** Integration tests kiểm chứng `401` khi thiếu/sai token, `200` khi hợp lệ, delta hash match, và FTS5 search tiếng Việt.

### `T7`: Custom Astro Design System, Theme Engine & Navigation Shell
- **Phạm vi tệp:** `src/styles/tokens.css`, `src/styles/reader.css`, `src/styles/mobile.css`, `src/layouts/ReaderLayout.astro`, `src/components/Topbar.astro`, `src/components/Sidebar.astro`, `src/components/TocRight.astro`, `src/components/MobileBottomBar.astro`, `src/components/SearchModal.astro`.
- **Đầu vào:** Design Tokens & Golden Sample v2 đã duyệt tại Gate #1.
- **Đầu ra:** Anti-FOUC theme bootstrapper (`paper`, `light`, `charcoal`, `navy`), Topbar tối giản chỉ gồm `☰` + Theme (popover trên Mobile), đầu Sidebar có nút **`Thư viện chính` (`/`)**, Mobile Bottom Bar 3 nút + TOC Bottom Sheet, và Search Modal (`Cmd/Ctrl + K`) gọi `/api/search`.
- **Verification Gate:** `npm run typecheck` (`astro check`) và `npm run lint` pass `0` lỗi.

### `T8`: SSR Pages, Full Local Sync & Visual Verification Gate
- **Phạm vi tệp:** `src/pages/index.astro`, `src/pages/[collection]/index.astro`, `src/pages/[collection]/[slug].astro`, `src/pages/standalone/[collection]/[slug].ts`, `src/pages/404.astro`, `src/components/CollectionCard.astro`.
- **Thực thi:**
  1. Chạy `npm run docs:sync -- --local --full` đẩy toàn bộ 7 bộ tài liệu từ Obsidian Vault vào `.local/techdocs.db`.
  2. Chạy `npm run build` kiểm tra production SSR bundle.
  3. Kiểm tra giao diện thực tế (Desktop & Mobile `360px`) trên `/`, `/rust/`, `/rust/02_ownership_borrowing_slices/`, xác nhận 4 themes, nút `Thư viện chính`, `0px` tràn ngang và tìm kiếm `/api/search` tiếng Việt.
- **Verification Gate:** `0` broken links, `0` lỗi SSR runtime, `0px` horizontal overflow trên `360px`.

### `T9`: Vercel Config, Tài liệu Vận hành & Sync Skill
- **Phạm vi tệp:** `vercel.json`, `README.md`, `C:\Users\vuman\.gemini\config\skills\knowledge-web-publisher\SKILL.md`.
- **Đầu ra:** Header cache hợp lý trên Vercel; `README.md` ngắn gọn hướng dẫn cấu hình Turso (`TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `SYNC_API_KEY`) 1 lần và quy trình dùng hàng ngày (`docs:add`, `docs:sync`, `docs:audit`); cập nhật skill `knowledge-web-publisher` đồng bộ v4.
- **Verification Gate:** Chạy đầy đủ `npm run typecheck`, `npm run lint`, `npm run test`, `npm run docs:validate`, `npm run build` tất cả xanh `100%`.

---

## Chốt Cổng Kiểm soát (Human Gate #2)

Sau khi rà soát:
1. Kiến trúc **A + C (One-Way Local Sync → Sync API → Turso libSQL/FTS5 → Astro SSR)** trong [02-spec.md](./02-spec.md).
2. Lộ trình **9 Atomic Tasks (`T1`–`T9`)** trong [03-implementation-plan.md](./03-implementation-plan.md).
3. Bản mẫu giao diện [02_ownership_borrowing_slices.preview.html](./golden/02_ownership_borrowing_slices.preview.html) đã bổ sung nút `Thư viện chính`.

Phản hồi duyệt **Human Gate #2** (nên chạy `/compact` trước khi bắt đầu phiên Build) để triển khai tuần tự từ `T1`.

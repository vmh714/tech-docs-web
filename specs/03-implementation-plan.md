# 03 — Implementation Plan (Atomic Tasks)

> **Trạng thái:** Chờ phê duyệt tại **Human Gate #2**  
> **Căn cứ:** [02-spec.md](./02-spec.md) và [AGENTS.md](../AGENTS.md)

Kế hoạch chia toàn bộ phạm vi MVP v1 thành **8 Atomic Tasks (`T1`–`T8`)** độc lập, có ranh giới đầu vào/đầu ra rõ ràng, phân tầng model tối ưu chi phí theo nguyên tắc **Cost-Aware Orchestration**, và chỉ mở task kế tiếp khi toàn bộ cổng kiểm thử tự động của task hiện tại vượt qua.

---

## Bảng tổng quan phân tầng thực thi

| Task | Tên tác vụ | Model Tier | Cổng xác minh (Done Gate) |
| :--- | :--- | :--- | :--- |
| `T1` | Bootstrap Workspace, Guardrails & `sources.config.json` | Execution (`flash`) | `tsc --noEmit` + `biome check` + `vitest run` pass |
| `T2` | Zod Schemas & Safe Vault/Junction Scanner | Execution (`flash`) | Unit tests cho schema + NTFS Junction cycle guard |
| `T3` | Obsidian Normalizer & Fenced-Block Classifier | Execution (`flash`) | Fixture tests trên mẫu thực tế TLPI, ELDD, LDD3, Rust |
| `T4` | AST Compiler, SVG Registry, Validator & CLI | Execution (`flash`) + Review | Integration tests + Golden Sample diff + `validate` pass |
| `T5` | Astro Design System, Theme Engine & Nav Shell | Execution (`flash`) | `astro check` + xác minh CSS 4 themes & nút `Thư viện chính` |
| `T6` | Routing Pages (`/`, `/[col]/`, `/[col]/[slug]/`) & Pagefind | Execution (`flash`) | `astro build` + Pagefind index thành công trên dữ liệu mock |
| `T7` | Full Vault Compile, Audit & Responsive Verification | Orchestrator + Browser | 7 collections pass Validator, `0px` overflow mobile `360px` |
| `T8` | Vercel Config, Docs & Update `knowledge-web-publisher` | Execution (`flash`) | Full CI (`typecheck` + `lint` + `test` + `build`) xanh 100% |

---

## Chi tiết từng Atomic Task

### `T1`: Bootstrap Workspace, Guardrails & `sources.config.json`
- **Phạm vi tệp:** `package.json`, `tsconfig.json`, `biome.json`, `vitest.config.ts`, `astro.config.mjs`, `sources.config.json`.
- **Đầu vào:** Danh sách nguồn trong [01-intent.md](./01-intent.md) mục 3.1 và stack trong [02-spec.md](./02-spec.md) mục 1.
- **Đầu ra:** Dự án cài đặt đầy đủ `astro`, `unified`, `remark-*`, `rehype-*`, `shiki`, `zod`, `pagefind`, `vitest`, `@biomejs/biome`, `typescript`; script chuẩn hóa (`compile`, `validate`, `test`, `typecheck`, `lint`, `build`); tệp `sources.config.json` ánh xạ đúng 7 nguồn từ Obsidian Vault.
- **Verification Gate:** `npm run typecheck`, `npm run lint`, `npm run test` (với smoke test khởi tạo) exit `0`.

### `T2`: Zod Schemas & Safe Vault/NTFS-Junction Scanner
- **Phạm vi tệp:** `compiler/schemas.ts`, `compiler/scanner.ts`, `tests/scanner.test.ts`.
- **Đầu vào:** Định nghĩa schema ở [02-spec.md](./02-spec.md) mục 3.
- **Đầu ra:** Bộ Zod schemas (`SourcesConfigSchema`, `ManifestSchema`, `DocEntrySchema`) + hàm `scanCollections()` đọc tệp đệ quy/không đệ quy, dereference symlink/junction an toàn có phát hiện vòng lặp (`realpath` set), sắp xếp theo `chapter | numeric | alpha`, và tự động phát hiện `00_Knowledge_Web`.
- **Verification Gate:** Unit test phủ các trường hợp symlink vòng lặp, skip files, extra prepend files (`learn_summary.md`), và sắp xếp chương.

### `T3`: Obsidian Normalizer & Fenced-Block Semantic Classifier
- **Phạm vi tệp:** `compiler/normalizer.ts`, `compiler/classifier.ts`, `tests/normalizer.test.ts`, `tests/classifier.test.ts`.
- **Đầu vào:** Quy tắc ở [02-spec.md](./02-spec.md) mục 4.1 & 4.2 + mẫu chuẩn [02_ownership_borrowing_slices.standardized.md](./golden/02_ownership_borrowing_slices.standardized.md).
- **Đầu ra:**
  - `normalizeMarkdown()`: xóa YAML frontmatter, xóa callout điều hướng `[[...]]`, xóa bảng số trang in ELDD, gỡ anchor `#page-XX-0`, phát hiện fence gãy, chuẩn hóa Title Case giữ nguyên acronyms.
  - `classifyFencedBlock()`: phân tách chính xác `source-code`, `file-tree`, `terminal-block`, `ascii-diagram`.
- **Verification Gate:** Bộ unit test chạy trên dữ liệu trích từ thực tế TLPI, ELDD, LDD3, C++ và Rust đạt `100%` pass.

### `T4`: AST Compiler, SVG Registry, Validator & CLI
- **Phạm vi tệp:** `compiler/diagrams.ts`, `compiler/markdown.ts`, `compiler/validator.ts`, `compiler/cli.ts`, `diagrams/rust/string-stack-heap-move.svg`, `diagrams/rust/slice-fat-pointer-buffer.svg`, `tests/compiler.test.ts`.
- **Đầu vào:** Hợp đồng Canonical HTML ở [02-spec.md](./02-spec.md) mục 5 + 2 SVG chuẩn từ Golden Sample v2.
- **Đầu ra:**
  - Pipeline `unified/remark/rehype` + `shiki` dual-theme + `rehype-katex` + Obsidian callouts + internal doc link resolver + directive `:::diagram{...}`.
  - `validator.ts` chặn triệt để tag cấm trong `mode: "article"`, YAML/wikilink rò rỉ, link nội bộ gãy, và SVG `viewBox` vượt quá `420`.
  - CLI hỗ trợ `--collection <id>` và `--audit`.
- **Verification Gate:** Biên dịch thử `02_Ownership_Borrowing_Slices.md` ra Canonical HTML và pass toàn bộ Contract Tests + Golden checks.

### `T5`: Custom Astro Design System, Theme Engine & Nav Shell
- **Phạm vi tệp:** `src/styles/tokens.css`, `src/styles/reader.css`, `src/styles/mobile.css`, `src/layouts/ReaderLayout.astro`, `src/components/Topbar.astro`, `src/components/Sidebar.astro`, `src/components/TocRight.astro`, `src/components/MobileBottomBar.astro`.
- **Đầu vào:** Design Tokens và cấu trúc giao diện đã duyệt trong [02_ownership_borrowing_slices.preview.html](./golden/02_ownership_borrowing_slices.preview.html) và [02-spec.md](./02-spec.md) mục 6.
- **Đầu ra:**
  - Anti-FOUC theme bootstrapper (`paper`, `light`, `charcoal`, `navy`).
  - Topbar tối giản chỉ gồm nút `☰` và bộ chọn theme (popover trên Mobile).
  - Sidebar có liên kết **`Thư viện chính` (`/`)** ở ngay đầu menu, tiếp theo là thẻ bộ sưu tập (`/collection/`) và danh sách chương.
  - Mobile Bottom Bar 3 nút + TOC Bottom Sheet + Desktop Sticky Scroll-Spy TOC.
- **Verification Gate:** `astro check` và `npm run lint` pass 0 lỗi.

### `T6`: Routing Pages (`/`, `/[collection]/`, `/[collection]/[slug]/`) & Pagefind
- **Phạm vi tệp:** `src/lib/manifest.ts`, `src/components/CollectionCard.astro`, `src/components/SearchModal.astro`, `src/pages/index.astro`, `src/pages/[collection]/index.astro`, `src/pages/[collection]/[slug].astro`, `src/pages/404.astro`.
- **Đầu vào:** Schema `compiled/manifest.json` và định tuyến mục 2 trong [02-spec.md](./02-spec.md).
- **Đầu ra:** Đầy đủ 4 nhóm tuyến trang tĩnh, nút mở Tìm kiếm toàn văn Pagefind (`Cmd/Ctrl + K` + nút tìm kiếm ở Trang chủ), khối "Đọc tiếp gần đây" lưu `localStorage`, điều hướng Prev/Next chương, và hỗ trợ `mode: "standalone"`.
- **Verification Gate:** `npm run build` (Astro + Pagefind) sinh `dist/` hoàn chỉnh trên dữ liệu compiled mẫu, tìm kiếm Pagefind trả kết quả tiếng Việt chính xác.

### `T7`: Full Vault Compile, Audit & Visual Verification Gate
- **Phạm vi:** Toàn bộ 7 bộ nguồn từ Obsidian Vault xuất ra `compiled/` (và `public/standalone/` nếu có).
- **Thực thi:** Chạy `npm run compile` + `npm run validate` + `npm run build`. Mở bản preview thực tế kiểm tra:
  - Trang chủ `/`, trang mục lục `/rust/`, trang đọc `/rust/02_ownership_borrowing_slices/`.
  - Kiểm tra trên cả Desktop và Mobile (`360px`) với cả 4 theme: xác nhận nút `☰` -> `Thư viện chính (/)`, `0px` overflow ngang, SVG vừa khít, tìm kiếm Pagefind hoạt động.
- **Verification Gate:** `0` broken links, `100%` pass Zod Validator, `astro build` exit `0`.

### `T8`: Vercel Config, Documentation & Skill Sync
- **Phạm vi tệp:** `vercel.json`, `README.md`, `C:\Users\vuman\.gemini\config\skills\knowledge-web-publisher\SKILL.md`.
- **Đầu ra:** Cấu hình header cache Vercel cho `/_astro/`, `/pagefind/`, `/standalone/`; `README.md` ngắn gọn phản ánh đúng kiến trúc v4; cập nhật skill xuất bản tri thức đồng bộ với CLI TypeScript mới.
- **Verification Gate:** Chạy chuỗi kiểm tra cuối (`npm run typecheck`, `npm run lint`, `npm run test`, `npm run validate`, `npm run build`) tất cả xanh 100% trước khi commit & sẵn sàng deploy.

---

## Chốt Cổng Kiểm soát (Human Gate #2)

Sau khi rà soát:
1. Nút **`Thư viện chính`** trong ngăn kéo menu của [02_ownership_borrowing_slices.preview.html](./golden/02_ownership_borrowing_slices.preview.html).
2. Kiến trúc kỹ thuật & Hợp đồng Canonical HTML trong [02-spec.md](./02-spec.md).
3. Lộ trình 8 Atomic Tasks trong [03-implementation-plan.md](./03-implementation-plan.md).

Phản hồi duyệt **Human Gate #2** để kích hoạt **Bước 3 & 4 (AI-Augmented Build + AI-Assisted Testing)** bắt đầu từ Task `T1`.

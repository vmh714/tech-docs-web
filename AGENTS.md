# AGENTS.md — TechDocs v4 Context Engineering Contract

Tài liệu này là **nguồn ngữ cảnh cấp hệ thống (Context Root)** bắt buộc đối với mọi tác vụ phát triển trên repository `tech_docs_web`. Mọi phiên làm việc AI và kiểm duyệt kỹ sư đều phải tuân thủ các quy tắc dưới đây.

---

## 1. Quy trình làm việc: Spec-Driven AI-Native SDLC (6 bước)

Không viết mã ứng dụng theo lối "vibe coding". Mọi thay đổi kiến trúc hoặc tính năng đều phải đi qua chu trình khép kín với điểm chốt của con người (**Human-in-the-loop Gate**):

1. **Plan & Intent (`specs/01-intent.md` hoặc `specs/intents/NNN-*.md`)**
   - Chuyển đổi nhu cầu thực tế thành mục tiêu, ràng buộc, phân tích trường hợp biên (edge cases) và tiêu chí nghiệm thu định lượng (Acceptance Criteria).
   - **🚧 Human Gate #1:** Phê duyệt `01-intent.md` (và Golden Sample nếu liên quan giao diện/biên dịch) trước khi thiết kế kỹ thuật.
2. **Design & Spec (`specs/02-spec.md` + `specs/03-implementation-plan.md`)**
   - Chốt kiến trúc tổng thể, lược đồ dữ liệu (Zod Schemas), hợp đồng **Canonical HTML**, Design Tokens và chia nhỏ công việc thành các **Atomic Tasks** độc lập kèm danh sách test cho từng task.
   - **🚧 Human Gate #2:** Phê duyệt đặc tả và kế hoạch triển khai trước khi cho phép viết bất kỳ dòng code ứng dụng nào.
3. **AI-Augmented Build (Theo từng Atomic Task)**
   - Chỉ triển khai đúng phạm vi của một Atomic Task tại một thời điểm, tuân thủ quy ước code và rào chắn tự động (Guardrails).
4. **AI-Assisted Testing**
   - Viết Unit Test / Integration Test / Contract Test song song với code trong từng Atomic Task; sửa lỗi dựa trên log cho đến khi toàn bộ test suite vượt qua.
5. **Review & Deploy (2 tầng)**
   - **Tầng 1 (Agent Audit):** Đối chiếu từng tiêu chí nghiệm thu trong `specs/`, chạy full `tsc --noEmit`, linter, contract validator, production build và broken-link audit.
   - **Tầng 2 (Human Review):** Kiểm tra trực quan trải nghiệm đọc thực tế trên Desktop & Mobile trước khi merge và deploy Vercel.
6. **Monitor & Maintain**
   - Mọi lỗi phát sinh hoặc nhu cầu nâng cấp v2 phải được tổng hợp thành một `intent` mới và quay lại Bước 1, không vá chắp trực tiếp vào code.

---

## 2. Nguyên tắc bất biến

1. **Context Engineering > Prompt Engineering:** Kiến trúc, schema, quy ước đặt tên, bảng màu và giới hạn thư viện phải nằm trong repository (`AGENTS.md`, `specs/`), không dựa vào trí nhớ hội thoại.
2. **Tách biệt Plan và Build:** Phiên thiết kế/phê duyệt đặc tả và phiên triển khai mã nguồn phải tách bạch; AI không tự duyệt cổng kiến trúc của chính mình.
3. **Atomic Tasks:** Chia nhỏ tác vụ có đầu vào/đầu ra tường minh và kiểm chứng được ngay bằng kiểm thử tự động trước khi chuyển bước.
4. **Phân tầng mô hình tối ưu chi phí (Cost-Aware Orchestration):** Tầng điều phối/lập kế hoạch (planning tier) đảm nhiệm thiết kế đặc tả, kiến trúc và rà soát cổng duyệt (Review Gates); các tác vụ thực thi có biên giới rõ ràng (boilerplate, chỉnh sửa lặp lại, cập nhật HTML/SVG theo mẫu, sinh unit test) được ủy quyền cho model thực thi nhẹ hơn và tiết kiệm chi phí hơn (`flash` / execution model).

---

## 3. Kiến trúc & Tech Stack chuẩn hóa

Hệ thống vận hành theo mô hình **A + C (One-Way Local Sync → Edge Database → Astro SSR)** gồm 3 tầng tách bạch:

- **Tầng 1 — Local Content Compiler & Lifecycle CLI (`compiler/`):**
  - Ngôn ngữ: **TypeScript (strict mode)** chạy trên Node.js.
  - Chuẩn hóa Markdown (Obsidian Preprocessor) → AST pipeline (`unified` + `remark-parse` + `remark-gfm` + `remark-math` + `remark-rehype` + `rehype-katex` + Shiki build-time) → Contract Validator (**Zod**).
  - Bộ lệnh vòng đời nội dung: `docs:add`, `docs:link` (hỗ trợ Windows NTFS Junction), `docs:remove`, `docs:sync` (đẩy delta theo SHA-256), `docs:sync --full` (tái tạo 100% DB từ Obsidian), `docs:validate`, `docs:audit`.
  - Kiểm thử: **Vitest** (unit tests cho chuẩn hóa, classifier, AST, DB repository và sync API).
- **Tầng 2 — Backend Sync/Search API & Edge Database (`db/`, `src/pages/api/`):**
  - Cơ sở dữ liệu: **Turso (`@libsql/client`)** — SQLite Edge kèm **FTS5** (hỗ trợ song song `file:./.local/techdocs.db` cục bộ khi dev/test và `libsql://` trên production mà không đổi mã nguồn).
  - Giao tiếp 1 chiều qua Sync API xác thực bằng `Bearer SYNC_API_KEY` (`GET /api/sync/hashes`, `POST /api/sync/batch`) và Search API công khai (`/api/search`).
- **Tầng 3 — Custom Astro SSR Reader (`src/`):**
  - Framework: **Custom Astro (`output: "server"`, `@astrojs/vercel`)** + TypeScript + CSS Design Tokens thuần (4 theme Anti-Halation, Mobile-First SVGs, Edge HTTP Cache `s-maxage` + `stale-while-revalidate`).

---

## 4. Rào chắn bắt buộc (Hard Guardrails & Forbidden Patterns)

Các hành vi sau bị **NGHIÊM CẤM** trong toàn bộ codebase:

1. **Cấm Markdown Parser bằng Regex tự chế:** Không lặp lại lỗi của `md_compiler.py` cũ; mọi phân tích cú pháp Markdown/HTML phải qua AST (`unified`/`remark`/`rehype`).
2. **Cấm dùng `<iframe>` cho bài đọc chuẩn (`mode: "article"`):** Nội dung bài học biên dịch từ Markdown hoặc HTML ngữ nghĩa phải render trực tiếp vào DOM của Astro để cuộn tự nhiên, tìm kiếm toàn văn 100% và không nhấp nháy. `mode: "standalone"` chỉ dùng cho các trang HTML+SVG tương tác có script riêng.
3. **Cấm nhốt nội dung phi-mã-nguồn vào hộp code (`<pre><code>`):**
   - Thẻ fenced code (` ``` `) và `<pre><code>` chỉ dành cho **mã nguồn thực thụ** (C++, Rust, C, Python, Bash/Shell script, TOML, CMake, Makefile, JSON/YAML config...).
   - Sơ đồ ASCII (memory layout, kiến trúc, luồng dữ liệu) phải chuyển đổi hoặc gắn directive để vẽ thành **Inline SVG** theme-aware (hoặc Mermaid).
   - **Quy chuẩn SVG Mobile-First:** Mọi Inline SVG phải thiết kế theo luồng dọc từ trên xuống dưới với `viewBox` có chiều rộng `<= 420` và CSS `width: 100%; min-width: 0; height: auto;` để hiển thị trọn vẹn 100% trên màn hình mobile `360px` mà **không cần cuộn ngang** hay phóng to.
   - Cây thư mục (`├──`, `└──`) dùng component `.file-tree`.
   - Nhật ký terminal / đầu ra console dùng component `.terminal-block`.
4. **Cấm sửa trực tiếp file nguồn trong Obsidian Vault & Cấm đồng bộ ngược từ Web (One-Way Sync):** Tầng 1 chỉ đọc nguồn (kể cả qua Windows NTFS Junction), trừ khi có lệnh phê duyệt chỉnh sửa file nguồn rõ ràng. Obsidian Vault là nguồn chân lý duy nhất; mọi API ghi dữ liệu (`POST /api/sync/batch`) bắt buộc xác thực bằng `Bearer SYNC_API_KEY` (timing-safe comparison) và kiểm định Zod payload.
5. **Cấm commit HTML biên dịch hay file DB cục bộ vào Git:** Thư mục `.local/` và các file `*.db` phải nằm trong `.gitignore`. Repository Git chỉ lưu mã nguồn, `specs/` và `diagrams/` SVG tuyển chọn; toàn bộ dữ liệu trên Turso DB luôn có thể tái tạo 100% qua `docs:sync --full`.
6. **Cấm vượt qua Guardrails:** Một Atomic Task chỉ được coi là hoàn thành khi đạt đồng thời:
   - `tsc --noEmit` (0 lỗi)
   - Linter/Formatter pass (0 lỗi)
   - `vitest run` pass 100%
   - Contract Validator pass trên bộ dữ liệu biên dịch (0 broken links, schema hợp lệ).

---

## 5. Quy ước lập trình & Giao tiếp kỹ thuật

- **Formatting Code:** Áp dụng **Allman brace style** (dấu `{` xuống dòng mới) cho TypeScript/JavaScript/CSS/C++/Rust theo quy ước nhất quán của hệ sinh thái dự án (trừ cấu hình bắt buộc bởi AST template hoặc tool chuẩn).
- **Naming:** `snake_case` cho tên file biên dịch/ID bộ sưu tập, `camelCase` cho biến/hàm TypeScript, `PascalCase` cho Type/Interface/Astro Component, `kebab-case` cho CSS class và Design Tokens.
- **Văn phong tài liệu (`specs/`):** Trực diện, kỹ thuật, súc tích, không dùng đại từ nhân xưng ngôi thứ nhất và thứ hai.

---

## 6. Ngữ cảnh Kỹ thuật & Bài học Vận hành (Context for Continued Development)

Tóm tắt các quyết định kỹ thuật đã triển khai và ràng buộc môi trường để các phiên phát triển tiếp theo kế thừa trực tiếp:

1. **Compiler & Phân loại (`compiler/`):**
   - `normalizer.ts`: loại bỏ YAML frontmatter, callout điều hướng `[[wikilinks]]` trong 20 dòng đầu, bảng mục lục trích từ PDF (`stripTopPdfTocTable`), neo chết `#page-XX-0`, sửa `## include|define` trong code fence, và chuẩn hóa tiêu đề tiếng Việt giữ nguyên `TECH_ACRONYMS`.
   - `classifier.ts`: `SOURCE_CODE_LANGS` bao gồm đầy đủ ngôn ngữ lập trình, cấu hình và tài liệu (`markdown`, `md`, `mdx`, `capnp`, `proto`, `protobuf`, `ignore`, `no_run`, `compile_fail`, `should_panic`) để tránh rơi nhầm sang `ascii-diagram` khi có mũi tên `->` hoặc bảng pipe.
   - `markdown.ts` (`rehypeWrapTables`): chèn `<colgroup><col style="width: ...%" /></colgroup>` trước khi bọc `.table-wrap` (giữ nguyên thẻ `<table>` không thêm attribute), tính trọng số từ `0.5 * mean + 0.5 * p90` của nội dung ô kèm sàn từ dài nhất `max(8, min(maxWordLen * 1.15, 18))`.

2. **Design System & Responsive CSS (`src/styles/`):**
   - `tokens.css`: 4 theme Anti-Halation (`paper`, `light`, `charcoal`, `navy`) kèm `--svg-*` và `--tok-*`. Mọi Inline SVG trong `diagrams/` bắt buộc dùng CSS variables thay cho màu hex cứng và đặt `<marker id="...">` duy nhất theo từng sơ đồ.
   - `reader.css` & `mobile.css`:
     - Dùng `overflow-x: clip` trên `html`, `body`, `.layout-shell` (không dùng `overflow-x: hidden` để bảo toàn `position: sticky` trên Desktop).
     - Áp dụng `overflow-wrap: anywhere` cho `.prose a`, `.callout`, `.doc-missing-badge` và `max-width: 100vw` tại `<= 820px`.
     - Bảng `.table-wrap table:has(> colgroup)` dùng `table-layout: auto`, `overflow-wrap: normal; word-break: normal` trên `th, td` (chống gãy giữa từ tiếng Việt trên mobile `360px`) và `min-width: 540px / 700px` cho bảng `>= 4 / >= 6` cột để cuộn ngang mượt.
     - Trên mobile (`<= 820px`), điều hướng mục lục chỉ nằm ở `.mobile-bottom-bar` (đã loại bỏ nút `#btn-topbar-toc` khỏi `Topbar.astro`).

3. **Taxonomy 2 cấp, Turso & Vercel Serverless (`db/`, `sources.config.json`):**
   - `collections` hỗ trợ `category` và `subcategory` (cập nhật schema idempotent qua `db/migrate.ts`). `autoDiscover.enabled` hiện đặt `false` trong `sources.config.json`.
   - **Quy tắc đóng gói Vercel:** Không đọc file tĩnh `db/schema.sql` bằng `fs.readFileSync` ở runtime (sẽ lỗi `ENOENT` trong `/var/task`); giữ DDL đồng bộ trong hằng `SCHEMA_SQL` của `db/schema.ts`.
   - **Windows PowerShell 5.1:** Chuỗi lệnh dùng `;` + kiểm tra `$LASTEXITCODE` (không dùng `&&`/`||`). Các thao tác đọc thư mục qua Windows NTFS Junction (`rust`, `cpp`, `tlpi`, `eldd`, `ldd3`) và sync Turso Cloud cần `BypassSandbox: true`.

4. **Trạng thái kho Diagram & Nợ kỹ thuật hiện hữu (xem chi tiết tại [TEMP_MD_TO_HTML_LESSONS.md](./TEMP_MD_TO_HTML_LESSONS.md)):**
   - `rust`: `25` docs — `asciiPending=0` (`17` Inline SVGs trong `diagrams/rust/`).
   - Các bộ còn tồn đọng `asciiPending`: `cpp_slide` (`2`), `tlpi` (`59`), `eldd` (`63`), `ldd3` (`34`), `cpp` (`80`).
   - Hạng mục cần xử lý tiếp theo: khử cảnh báo KaTeX `[unknownSymbol]`/`[unicodeTextInMathMode]` cho chữ tiếng Việt trong `$...$`, thay phụ thuộc `:has()` trên bảng bằng class tĩnh song song, viết lại `compileHtmlSource()` bằng `rehype-parse` thay regex, và bổ sung kiểm thử viewport regression trên `360px`.

5. **Bộ Workspace Skills Đa-Agent (`.agents/skills/`):**
   - [techdocs-dev-loop](.agents/skills/techdocs-dev-loop/SKILL.md): Điều phối vòng lặp khép kín `Coder <-> Reviewer <-> Visual QA` (giữ `conversationId` qua `send_message`, `MAX_ROUNDS = 3`, hỗ trợ chế độ **Review-First**).
   - [techdocs-code-review](.agents/skills/techdocs-code-review/SKILL.md): Checklist Two-Stage Review (Spec/Hard Guardrails + UI Architecture/A11y) ở chế độ chỉ đọc.
   - [techdocs-visual-qa](.agents/skills/techdocs-visual-qa/SKILL.md): Kiểm thử trình duyệt thực tế bằng MCP `chrome_devtools` trên Desktop (`1440x900x1`) & Mobile (`360x800x2,mobile,touch`), kèm probe tự động `scripts/dom_probe.js`.

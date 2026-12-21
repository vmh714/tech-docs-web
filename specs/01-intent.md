# 01 — Plan & Intent: TechDocs Web Reader (v4.1)

> **Trạng thái:** `v4.1` — Đã chốt yêu cầu & triển khai (Human Gate v4.1 đã thông qua)  
> **Phạm vi:** Định hình mục tiêu dài hạn, quy tắc chuẩn hóa nguồn Markdown Obsidian, định hướng UI/UX đọc thoải mái, danh mục loại bỏ tính năng dư thừa (Non-Goals), và tiêu chí nghiệm thu thực tế trên 4 viewport.

---

## 1. Mục tiêu & Bối cảnh (Vision & Problem Statement)

Phiên bản v3 trước đây được xây dựng theo lối chắp vá, dẫn đến bốn điểm nghẽn mang tính cấu trúc:

1. **Lệch chuẩn giữa tài liệu và mã nguồn (Spec Drift):** Mô tả kiến trúc tụt hậu so với thực tế; không có schema hợp đồng dữ liệu hay bộ test tự động.
2. **Chất lượng biên dịch Markdown thấp:** Bộ phân tích regex thuần (`md_compiler.py`, 926 dòng) dễ gãy khi gặp bảng phức tạp, công thức toán, callout lồng nhau hoặc code block lỗi cú pháp.
3. **Lạm dụng hộp mã nguồn (`<pre><code>`) & ASCII Box:** Nhiều khối không phải mã nguồn (sơ đồ bộ nhớ, cây thư mục, nhật ký khởi động/console) vẫn bị nhốt trong hộp code ` ``` `, khiến trải nghiệm đọc nặng nề và vỡ cột trên điện thoại.
4. **Hạn chế của App Shell dùng `<iframe>`:** Tải trang qua `iframe` gây độ trễ, nhấp nháy và khó đồng bộ theme/font/TOC tự nhiên.

**Mục tiêu của v4.1:** Vận hành nền tảng xuất bản & đọc tài liệu kỹ thuật dài hạn theo mô hình **Spec-Driven AI-Native SDLC**, tách biệt hoàn toàn **Tầng Biên dịch Chuẩn hóa (Compiler CLI)** khỏi **Tầng Trình đọc (Custom Astro SSR Reader)**, tập trung tối đa vào **công thái học đọc sâu** mà không nhồi nhét công cụ tìm kiếm toàn văn hay bộ lọc mục lục dư thừa.

---

## 2. Kịch bản sử dụng & Đối tượng đọc

- **Đọc học sâu trên Desktop (`1440×900` & `1920×1080`):** Nghiên cứu các bộ sách và chuyên đề dài (TLPI, ELDD, LDD3, C++ Core & Slides, Rust Systems Programming). Cần cột chữ vừa tầm mắt (`72ch`), **mục lục hiển thị tự nhiên (native) không bắt buộc bấm mở chủ động** và không bị đẩy thọt vào giữa màn hình rộng, đối chiếu code sắc nét và sơ đồ kiến trúc rõ ràng.
- **Đọc trên Tablet / Split-screen (`821px–1080px`):** Đảm bảo không phát sinh vùng chết mất điều hướng mục lục.
- **Đọc linh hoạt trên Mobile (`<= 820px`, trọng tâm `360×800`):** Đọc một tay trong vùng ngón cái (Thumb-Zone Ergonomics), giao diện gọn không bị thanh công cụ che chữ, bảng và code cuộn ngang độc lập không gãy giữa từ tiếng Việt, sơ đồ SVG hiển thị trọn vẹn không cuộn ngang.

---

## 3. Kiểm toán nguồn Obsidian & Chuẩn hóa đầu vào

### 3.1 Danh mục nguồn cấu hình (`sources.config.json`)

Hệ thống kế thừa đầy đủ 7 luồng nguồn trong Obsidian Vault (chỉ đọc từ Vault, hỗ trợ Windows NTFS Junction an toàn):

| ID | Tên bộ sưu tập | Category | Subcategory | Đường dẫn nguồn trong Obsidian Vault | Sắp xếp |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `cpp` | C++ Core & Embedded Architecture | `Programming Language Knowledge` | `C++` | `20_Languages_Dev/C++/knowledge_summary/knowledge` (+ `learn_summary.md`) | `numeric` |
| `cpp_slide` | C++ Training Slides | `Programming Language Knowledge` | `C++` | `20_Languages_Dev/C++/slide` (đệ quy) | `numeric` |
| `rust` | Rust Systems Programming | `Programming Language Knowledge` | `Rust` | `20_Languages_Dev/Rust` (đệ quy) | `numeric` |
| `tlpi` | The Linux Programming Interface (TLPI) | `Books` | `OS` | `10_Embedded_Systems/Embedded_Linux/linux_programming_interface_book` | `chapter` |
| `eldd` | Essential Linux Device Drivers (ELDD) | `Books` | `OS` | `10_Embedded_Systems/Embedded_Linux/essential_linux_device_drivers_book` | `chapter` |
| `ldd3` | Linux Device Drivers 3rd Edition (LDD3) | `Books` | `OS` | `10_Embedded_Systems/Embedded_Linux/linux_device_drivers_3rd_book` | `chapter` |
| `knowledge_notes` | Tri Thức Kỹ Thuật (`00_Knowledge_Web`, hiện `autoDiscover.enabled = false`) | `Knowledge Notes` | `—` | `00_Knowledge_Web` (tự động phát hiện khi bật) | `numeric` |

### 3.2 Quy tắc chuẩn hóa đầu vào bắt buộc

1. **Loại bỏ nhiễu Obsidian nội bộ:** YAML frontmatter (`tags`, `aliases`) và callout điều hướng `[[wikilinks]]` ở đầu tệp.
2. **Loại bỏ nhiễu trích xuất PDF:** Bảng mục lục kèm số trang in đầu chương (`stripTopPdfTocTable`), neo chết `#page-XX-0`, sửa heading giả `## include|define` trong code fence và khử lỗi C preprocessor (`#define`, `include <...>`) lọt thành heading trong các bộ sách import từ PDF (nợ dữ liệu đang theo dõi ở ELDD `ch12`).
3. **Phân loại khối kỹ thuật nghiêm ngặt:** Chỉ đưa mã nguồn thực thụ vào `<pre><code>`; sơ đồ ASCII chuyển sang Inline SVG (`viewBox width <= 420`); cây thư mục sang `.file-tree`; log console sang `.terminal-block` (`.terminal-head`).
4. **Chuẩn hóa tiêu đề:** Title Case giữ nguyên `TECH_ACRONYMS`; khử dấu backtick thô (`cleanDisplayTitle`) ở sidebar, mục lục, trang danh sách collection và nút điều hướng bài trước/sau.

---

## 4. Kiến trúc Xuất bản & Đồng bộ (A + C: One-Way Sync)

```text
[Obsidian Vault / NTFS Junctions]  ◄── Nguồn chân lý duy nhất (chỉ edit tại máy)
        │  (Read-only ingestion)
        ▼
[Tầng 1: Local Compiler & Lifecycle CLI — TypeScript + unified/remark/rehype + Shiki + KaTeX]
        │  - docs:add / docs:link / docs:remove / docs:sync / docs:validate / docs:audit
        │  - Strip Obsidian noise, AST parsing, Contract validation (0 broken links)
        │  - Đối chiếu SHA-256 -> chỉ đẩy phần thay đổi (Delta)
        ▼  (HTTPS POST /api/sync/batch + Bearer SYNC_API_KEY)
[Tầng 2: Backend Sync API + Turso (libSQL Edge)]
        │  - Upsert Canonical HTML & headings
        │  - Git repo hoàn toàn sạch (không commit HTML sinh ra hay *.db)
        ▼
[Tầng 3: Astro SSR Reader trên Vercel]
           - mode: "article"    -> Render trực tiếp vào DOM (Zero iframe)
           - mode: "standalone" -> Phục vụ nguyên bản HTML+SVG tương tác
           - Cập nhật nội dung trong 1–2 giây mà không cần rebuild toàn bộ site
```

---

## 5. Định hướng UI/UX & Công thái học Đọc Dài hạn

1. **4 Theme đọc chống lóa (Anti-Halation — WCAG AA `>= 4.5:1`):**
   - `Paper` (mặc định ban ngày — `#F7F4EC`), `Light` (`#FCFCFD`), `Charcoal` (`#14161A`), `Navy` (`#151B26`).
   - Toàn bộ cặp màu văn bản chính, `--text-muted`, `--tok-comment` và `--callout-warn-text` đạt tương phản tối thiểu `4.5:1`; thống nhất `--body-weight: 400` khớp font `Be Vietnam Pro` đã nạp.
   - Chấm `.theme-dot` (`10px`) có viền tương phản mảnh để hiển thị rõ trên nền dark themes (`charcoal`/`navy`).

2. **Typography, Bảng biểu & Thành phần kỹ thuật:**
   - **Tỷ lệ 5 lớp màn hình & Typography thích ứng:** Mở rộng `.layout-shell` tới `max-width: 1920px` để tận dụng tối đa 2 lề trắng trên màn rộng, nới rộng Sidebar trái (`260→296→336px`), TOC phải (`236→268→304px`), tách `--measure` (`74ch–78ch`) cho đoạn văn đọc dài khỏi `--content-wide` (`840–1040px`) cho bảng/code/article-column, và tăng `--reader-size` theo từng màn (`15.5px` Mobile / `16px` Tablet / `16.5px` Laptop 13" / `17.5px` Desktop 15" / `18.5px` Wide 24"+).
   - **Bảng biểu chống gãy chữ:** Mọi `<table>` trong `.prose` đều nằm trong `.table-wrap` cuộn ngang độc lập, áp dụng `overflow-wrap: normal; word-break: normal;` trên `th, td` và `white-space: nowrap;` cho cột mã ngắn đầu tiên (`td:first-child code`), chặn triệt để lỗi gãy giữa từ (`Strin / g`, `destr / oy`) trên cả `1920px` lẫn `360px`.
   - **Code Block & Terminal Block:** Shiki dual-theme tĩnh lúc build, header tối giản (tên ngôn ngữ + nút Copy); `.terminal-head` (`OUTPUT / SHELL`) có padding đồng đều trên mọi viewport.
   - **Callout & Inline Code:** Phối màu nền `code` bên trong `.callout` hài hòa theo `--callout-color`; `em code` có lề ngang rõ ràng tránh dính dấu `/` và ngoặc.
   - **Inline SVG Mobile-First:** Luồng dọc `viewBox width <= 420`, dùng CSS variables `--svg-*` / `--bg-card`, thứ tự paint đảm bảo nhãn không bị mũi tên cắt ngang, khung `.diagram-card` có `overflow: hidden` an toàn.
   - **Scrollbar mảnh (`6px`):** Mọi vùng cuộn nội bộ (`.sidebar-left`, bảng, code, terminal, TOC) dùng thin scrollbar đồng bộ theme token; không lộ thanh scrollbar mặc định `15–16px` của Windows.

3. **Thanh điều hướng tối giản, Overlay & Bố cục thích ứng:**
   - **Topbar tối giản:** Bên trái chỉ có nút `☰` (mở drawer trên Mobile, bật/tắt Focus Mode trên Desktop) + brand `TechDocs` (Desktop); bên phải **chỉ có 1 nút gọn chọn 4 theme mở list popover** (`#btn-theme-trigger` -> `#theme-popover` cho cả Desktop và Mobile; **bỏ dải 4 `.theme-pills` dàn ngang**). Ở dải trung gian `821px–1080px` hiển thị thêm nút gọn `≡ Mục lục` (`.tablet-only`). **Không có nút tìm kiếm `Ctrl+K` và không có ô lọc mục lục.**
   - **Sidebar điều hướng:** Đầu menu luôn có nút **`Thư viện chính` (`/`)** kèm badge tổng số bộ sưu tập (`allCollections`); hiển thị phân tầng Taxonomy 2 cấp (`category` / `subcategory`) trên trang chủ; trên Mobile có header + nút `Đóng` riêng.
   - **Quản lý Overlay & Mobile Safe-Area:** Khóa scroll nền (`body.overlay-open { overflow: hidden }`), đồng bộ `inert` và `aria-expanded`/`aria-controls` cho drawer đóng; khai báo `viewport-fit=cover`, `env(safe-area-inset-bottom)` và `100dvh`/`75dvh`; phân tầng `z-index` rõ ràng (`.topbar: 85` không kẹp `.theme-popover`).
   - **Mục lục bài viết (TOC — Chờ chốt tại Human Gate v4.1):**
     - **Mobile (`<= 820px`):** Thanh tác vụ đáy 3 nút (`‹ Trước` | `≡ Mục lục` mở Bottom Sheet dạng list chọn | `Sau ›`), **không có ô lọc mục lục**.
     - **Desktop (`> 820px`):** Hiển thị **native** (không buộc bấm nút mở chủ động). Hai phương án chốt:
       - **Phương án A (Native Right Rail sát biên):** Cột TOC hiển thị trực tiếp bên phải, căn chỉnh hợp lý trên màn rộng `1920px+` (không bị `max-width` đẩy thọt vào giữa), dùng thin scrollbar `6px`; ở màn trung gian `821–1080px` chuyển về list chọn gọn.
       - **Phương án B (Native List đầu bài):** Hiển thị sẵn khối danh sách mục lục gọn ngay đầu bài viết trên layout 2 cột sạch (giống danh sách chọn trên Mobile, triệt tiêu hoàn toàn cột phụ thứ 3, scrollbar lơ lửng và vùng chết `821–1080px`).

4. **Tiện ích cá nhân tối giản:**
   - Chỉ giữ thẻ **"Đọc tiếp gần đây"** từ `localStorage` trên trang chủ `/`.

---

## 6. Phạm vi MVP v4.1, Roadmap v2 & Non-Goals

| Nhóm | Tính năng |
| :--- | :--- |
| **MVP v4.1 (Đã có & Đồng bộ)** | - Lifecycle & Compiler CLI (`docs:add`, `docs:link`, `docs:remove`, `docs:sync`, `docs:sync --full`, `docs:validate`, `docs:audit`).<br>- Turso libSQL + local SQLite parity (`file:./.local/techdocs.db`) và Backend Sync/Health API (`/api/health`, `/api/sync/hashes`, `/api/sync/batch`).<br>- Taxonomy 2 cấp (`category` / `subcategory`), `autoDiscover.enabled = false`, 17 Inline SVGs cho `rust`.<br>- Astro SSR Reader tối giản: 4 Anti-Halation themes (WCAG AA), Topbar `☰` + Theme, đầu menu `Thư viện chính (/)` kèm badge tổng số bộ, chống gãy từ bảng, thin scrollbar `6px`, overlay scroll-lock/`inert`/safe-area, `cleanDisplayTitle()`, `.terminal-head` padding.<br>- TOC hiển thị **native** trên Desktop (chốt phương án A/B tại Gate v4.1) & Bottom Sheet 3 nút trên Mobile.<br>- Bộ Workspace Skills đa-agent (`.agents/skills/`: `techdocs-dev-loop`, `techdocs-code-review`, `techdocs-visual-qa` kèm `dom_probe.js` & `cdp_audit.mjs`). |
| **Roadmap v2** | - Đồng bộ tiến độ đọc, đánh dấu chương đã đọc và bookmark giữa các thiết bị qua Turso DB.<br>- Ghi chú / highlight cá nhân + Export/Import JSON.<br>- Chế độ đọc Offline (PWA / Service Worker).<br>- Hoàn tất chuyển đổi các `asciiPending` còn tồn đọng (`cpp_slide`, `tlpi`, `eldd`, `ldd3`, `cpp`) sang Inline SVG. |
| **Non-Goals (CẤM tự bổ sung)** | - **Không xây dựng / loại bỏ hoàn toàn tính năng lọc mục lục** (`#toc-filter-input`).<br>- **Không xây dựng / loại bỏ hoàn toàn UI tìm kiếm từ khóa trong bể văn bản** (`SearchModal`, nút `Tìm Ctrl+K`, ô tìm kiếm trang chủ `/`).<br>- Không nút chuyển Sans/Serif, nút `A-`/`A+`, dòng `~N phút đọc`.<br>- Không CMS sửa Markdown 2 chiều trên web, không dùng Obsidian Git, không tự ý ghi đè tệp gốc trong Obsidian Vault. |

---

## 7. Tiêu chí Nghiệm thu Định lượng (Acceptance Criteria)

1. **Chuẩn hóa & Toàn vẹn Dữ liệu:**
   - `100%` tài liệu biên dịch pass Zod Schema; `0` broken internal links; `0` YAML frontmatter/wikilink điều hướng rò rỉ.
   - `0` dấu backtick thô trên tiêu đề sidebar, mục lục, trang danh sách collection và điều hướng bài trước/sau.
2. **Chất lượng UI/UX trên 4 Viewport (`1920×1080`, `1440×900`, `960×800`, `360×800`):**
   - `0px` tràn ngang toàn trang ở cả 4 viewport; `0` lỗi gãy giữa từ tiếng Việt trong bảng (`Strin / g`, `destr / oy`).
   - `0` lỗi scrollbar mặc định dày `>= 15px` chen giữa màn hình; toàn bộ scrollbar nội bộ mỏng `6px`.
   - `0` UI tìm kiếm từ khóa (`#btn-search-open`, `#search-modal`, `#btn-hub-search`) và `0` ô lọc mục lục (`#toc-filter-input`).
   - Mục lục Desktop hiển thị **native** ngay khi mở bài (không phải bấm nút mở chủ động) và không có vùng chết ở `821–1080px`.
   - Tương phản WCAG AA `>= 4.5:1` trên cả 4 theme; `0` console error / exception / HTTP `>= 400`.
3. **Chất lượng Mã & Build:**
   - `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` đều đạt `exit 0`.

---

## 8. Mẫu Đối chiếu Vàng (Golden Sample Reference)

- **Markdown đã chuẩn hóa:** [02_ownership_borrowing_slices.standardized.md](file:///c:/Users/vuman/Documents/Obsidian%20Vault/60_Apps_Tools/tech_docs_web/specs/golden/02_ownership_borrowing_slices.standardized.md)
- **Bản xem trước HTML + SVG + 4 Themes:** [02_ownership_borrowing_slices.preview.html](file:///c:/Users/vuman/Documents/Obsidian%20Vault/60_Apps_Tools/tech_docs_web/specs/golden/02_ownership_borrowing_slices.preview.html)

---

## 9. Trạng thái Cổng Kiểm soát (**Human Gate v4.1 — Đã chốt**)

1. **Theme Switcher (`Paper / Light / Charcoal / Navy`):** Thống nhất dạng **nút gọn mở list popover** (`#btn-theme-trigger` + `#theme-popover`) trên cả Desktop và Mobile.
2. **Mục lục bài viết (TOC):** Hiển thị **native** `.toc-right` trên Desktop `> 1080px` (`max-width: min(1680px, 100%)` + thin scrollbar `6px`); nút `.tablet-only` ở `821px–1080px`; Bottom Bar 3 nút ở `<= 820px`. Loại bỏ `#toc-filter-input`.
3. **Tìm kiếm từ khóa toàn văn:** Gỡ hoàn toàn UI tìm kiếm (`SearchModal.astro`, `#btn-search-open`, `#btn-hub-search`, `Ctrl+K`), giữ `/api/search` & `docs_fts` ở backend để bảo toàn DB schema và bộ kiểm thử.

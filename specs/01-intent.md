# 01 — Plan & Intent: Tái thiết kế TechDocs Web Reader (v4)

> **Trạng thái:** Đã duyệt bản mẫu giao diện tại **Human Gate #1** — Chuyển sang **Bước 2 (Design & Spec)**  
> **Phạm vi:** Định hình mục tiêu dài hạn, bài toán chuẩn hóa nguồn Markdown Obsidian, định hướng UI/UX đọc thoải mái, tiêu chí nghiệm thu và mẫu đối chiếu (Golden Sample).

---

## 1. Mục tiêu & Bối cảnh (Vision & Problem Statement)

Phiên bản v3 trước đây được xây dựng theo lối chắp vá, dẫn đến bốn điểm nghẽn mang tính cấu trúc:

1. **Lệch chuẩn giữa tài liệu và mã nguồn (Spec Drift):** Mô tả kiến trúc tụt hậu so với thực tế; không có schema hợp đồng dữ liệu hay bộ test tự động.
2. **Chất lượng biên dịch Markdown thấp:** Bộ phân tích regex thuần (`md_compiler.py`, 926 dòng) dễ gãy khi gặp bảng phức tạp, công thức toán, callout lồng nhau hoặc code block lỗi cú pháp.
3. **Lạm dụng hộp mã nguồn (`<pre><code>`) & ASCII Box:** Nhiều khối không phải mã nguồn (sơ đồ bộ nhớ, cây thư mục, nhật ký khởi động/console) vẫn bị nhốt trong hộp code ` ``` `, khiến trải nghiệm đọc nặng nề và vỡ cột trên điện thoại.
4. **Hạn chế của App Shell dùng `<iframe>`:** Tải trang qua `iframe` gây độ trễ, nhấp nháy, khó đồng bộ theme/font/TOC và không thể lập chỉ mục tìm kiếm toàn văn (Full-Text Search) tự nhiên.

**Mục tiêu của v4:** Xây dựng một nền tảng xuất bản & đọc tài liệu kỹ thuật dài hạn theo mô hình **Spec-Driven AI-Native SDLC**, tách biệt hoàn toàn **Tầng Biên dịch Chuẩn hóa (Compiler CLI)** khỏi **Tầng Trình đọc Tĩnh (Custom Astro Reader)**, đạt chuẩn công thái học đọc sâu tương đương các tài liệu kỹ thuật hàng đầu (*The Rust Book*, *LearnCpp*, *Crafting Interpreters*, *React.dev*, *Fumadocs/Starlight*).

---

## 2. Kịch bản sử dụng & Đối tượng đọc

- **Đọc học sâu trên Desktop:** Nghiên cứu các bộ sách và chuyên đề dài (TLPI 64 chương, ELDD 21 chương, LDD3 18 chương, C++ Core & Slides, Rust Systems Programming). Cần cột chữ vừa tầm mắt, mục lục bám theo vị trí cuộn (Sticky Scroll-Spy TOC), đối chiếu code sắc nét, phóng to sơ đồ kiến trúc và tìm kiếm toàn văn tức thì (`Cmd/Ctrl + K`).
- **Đọc linh hoạt trên Mobile:** Đọc một tay trong vùng ngón cái (Thumb-Zone Ergonomics), giao diện gọn không bị thanh công cụ che chữ, bảng và code cuộn ngang độc lập không xung đột cử chỉ, sơ đồ SVG phóng to thu gọn mượt.

---

## 3. Kiểm toán nguồn Obsidian & Chuẩn hóa đầu vào

### 3.1 Danh mục nguồn kế thừa từ `sources.json` (v3)

Hệ thống mới kế thừa đầy đủ 7 luồng nguồn hiện có trong Obsidian Vault (chỉ đọc từ Vault, hỗ trợ Windows NTFS Junction an toàn):

| ID | Tên bộ sưu tập | Category | Subcategory | Đường dẫn nguồn trong Obsidian Vault | Sắp xếp |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `cpp` | C++ Core & Embedded Architecture | `Programming Language Knowledge` | `C++` | `20_Languages_Dev/C++/knowledge_summary/knowledge` (+ `learn_summary.md`) | `numeric` |
| `cpp_slide` | C++ Training Slides | `Programming Language Knowledge` | `C++` | `20_Languages_Dev/C++/slide` (đệ quy) | `numeric` |
| `rust` | Rust Systems Programming | `Programming Language Knowledge` | `Rust` | `20_Languages_Dev/Rust` (đệ quy) | `numeric` |
| `tlpi` | The Linux Programming Interface (TLPI) | `Books` | `OS` | `10_Embedded_Systems/Embedded_Linux/linux_programming_interface_book` | `chapter` |
| `eldd` | Essential Linux Device Drivers (ELDD) | `Books` | `OS` | `10_Embedded_Systems/Embedded_Linux/essential_linux_device_drivers_book` | `chapter` |
| `ldd3` | Linux Device Drivers 3rd Edition (LDD3) | `Books` | `OS` | `10_Embedded_Systems/Embedded_Linux/linux_device_drivers_3rd_book` | `chapter` |
| `knowledge_notes` | Tri Thức Kỹ Thuật (`00_Knowledge_Web`, đã tắt `autoDiscover.enabled = false`) | `Knowledge Notes` | `—` | `00_Knowledge_Web` (tự động phát hiện khi bật) | `numeric` |

### 3.2 Các dị thường thực tế đã phát hiện & Quy tắc chuẩn hóa

Qua khảo sát trực tiếp các tệp `.md` gốc trong Vault, Tầng 1 (Compiler / Standardizer) phải xử lý dứt điểm 5 nhóm dị thường sau trước khi sinh **Canonical HTML**:

1. **Siêu dữ liệu phục vụ tìm kiếm nội bộ Obsidian (bắt buộc loại bỏ):**
   - Khối YAML frontmatter đầu file (`tags`, `aliases` ở bộ `rust`, ví dụ `01_Core_Syntax_Cargo_Memory_Model.md`, `02_Ownership_Borrowing_Slices.md`).
   - Khối callout điều hướng cục bộ chứa Obsidian wikilinks ngay dưới tiêu đề H1 (ví dụ: `> [!INFO] Liên kết Lộ trình` chứa `[[00_Rust_Master_Roadmap]] | [[03_...]]`), vì hệ thống Web Reader đã có Sidebar và nút `Trước / Sau` chuẩn hóa.
2. **Nhiễu trích xuất từ PDF sách kỹ thuật:**
   - Bảng mục lục kèm số trang in đầu chương (ví dụ bảng `Trong Chương Này | 18, 30, 31...` trong ELDD `ch02_a_peek_inside_the_kernel.md`) và liên kết neo chết dạng `[3.4](#page-27-0)` (trong TLPI `ch03_system_programming_concepts.md`).
   - Dấu đóng mở fence code bị gãy hoặc mất dòng mở ```` ```c ```` (ví dụ đoạn `# include <linux/init.h>` bị chuyển thành heading `## include` kèm dấu ```` ``` ```` mồ côi trong LDD3 `ch02_building_and_running_modules.md`). Compiler phải phát hiện cảnh báo để sửa chuẩn.
3. **Quy tắc nghiêm ngặt về Hộp Mã nguồn (Fenced Code Blocks):**
   - **Chỉ nhúng mã nguồn thực thụ** (`cpp`, `c`, `rust`, `python`, `bash`/`sh`, `toml`, `cmake`, `json`, `yaml`, `asm`, `makefile`) vào thẻ `<pre><code>`.
   - **Sơ đồ ASCII (ASCII Box / Memory Map / Flow):** Không render như hộp code thô. Tách riêng thành directive ngữ nghĩa (như `:::diagram{...}`) để vẽ lại bằng **Inline SVG** tương thích đa theme (hoặc Mermaid với sơ đồ luồng tiêu chuẩn).
   - **Cây thư mục (`├──`, `└──`):** Tách thành khối `.file-tree` chuyên dụng, không dán nhãn ngôn ngữ code giả.
   - **Nhật ký terminal / console (`dmesg`, `% make`, `root# insmod`):** Tách thành khối `.terminal-block` phân biệt rõ với mã nguồn biên dịch được.
4. **Chuẩn hóa tiêu đề & định danh:**
   - Chuyển tiêu đề ALL-CAPS (như `# PHẦN 2: TRÁI TIM CỦA RUST — ...`) về Title Case sạch sẽ, giữ nguyên từ viết tắt kỹ thuật (`API`, `DMA`, `ECU`, `FFI`, `IPC`, `POSIX`, `RAII`, `STM32`, `TCP/IP`, `UART`, `UTF-8`...).
5. **Di sản thư mục `polished/` cũ:**
   - Toàn bộ mã nguồn bản v3 (bao gồm 36 file `polished/` cũ) đã được lưu trữ an toàn tại Git branch `archive/v3-legacy` và tag `archive-v3-legacy`.
   - Hệ thống mới biên dịch lại thống nhất từ nguồn Markdown chuẩn hóa; các sơ đồ SVG chất lượng cao sẽ được xây dựng lại theo Design Tokens mới dựa trên mẫu Golden Sample.

---

## 4. Định hướng Kiến trúc & Quy trình Xuất bản (A + C: One-Way Sync)

```text
[Obsidian Vault / NTFS Junctions]  ◄── Nguồn chân lý duy nhất (chỉ edit tại máy)
        │  (Read-only ingestion)
        ▼
[Tầng 1: Local Compiler & Lifecycle CLI — TypeScript + unified/remark/rehype + Shiki + KaTeX]
        │  - docs:add / docs:link / docs:remove / docs:sync
        │  - Strip Obsidian noise, AST parsing, Contract validation (0 broken links)
        │  - Đối chiếu SHA-256 -> chỉ đẩy phần thay đổi (Delta)
        ▼  (HTTPS POST /api/sync/batch + Bearer SYNC_API_KEY)
[Tầng 2: Backend Sync/Search API + Turso (libSQL Edge + FTS5)]
        │  - Upsert Canonical HTML, headings, và bảng chỉ mục FTS5 tiếng Việt
        │  - Git repo hoàn toàn sạch (không commit HTML sinh ra)
        ▼
[Tầng 3: Astro SSR Reader trên Vercel]
           - mode: "article"    -> Render trực tiếp vào DOM (Zero iframe)
           - mode: "standalone" -> Khung cách ly cho HTML+SVG micro-apps tương tác
           - Cập nhật nội dung trong 1–2 giây mà không cần rebuild toàn bộ site
```

---

## 5. Định hướng UI/UX & Công thái học Đọc Dài hạn

Tổng hợp từ 5 hệ quy chiếu (*Rust Book*, *LearnCpp*, *Crafting Interpreters*, *React.dev*, *Fumadocs/Starlight*):

1. **4 Theme đọc chống lóa (Anti-Halation):**
   - `Paper` (mặc định ban ngày — nền giấy ấm `#F7F4EC`, chữ `#1F2328`).
   - `Light` (nền trắng dịu `#FCFCFD`, chữ `#111827`).
   - `Charcoal` (mặc định ban đêm — nền than chì `#14161A`, chữ `#E2E5EB`, giảm đậm quang học nhẹ).
   - `Navy` (đọc đêm trầm — nền `#151B26`, chữ `#D8DEE9`).
2. **Typography tối giản cho Tiếng Việt & Kỹ thuật:**
   - Độ rộng cột văn bản khóa ở `68ch` (ngưỡng vàng `65ch–72ch`), `line-height: 1.72` cho thân bài; khối code/diagram/bảng mở rộng mượt trong khung chứa.
   - Chuẩn hóa một bộ font tối ưu cho Tiếng Việt (`Be Vietnam Pro` cho văn bản + `JetBrains Mono` cho mã nguồn), cỡ chữ tự co giãn đáp ứng theo màn hình bằng `clamp()`.
   - **Loại bỏ nút chuyển Sans/Serif, nút `A-`/`A+` và trường số phút đọc (`~N phút đọc`)** để giữ giao diện đọc sạch sẽ, không nhiễu thị giác.
3. **Thanh điều hướng tối giản, Bố cục thích ứng & Mobile Thumb-Zone:**
   - **Top Navbar tối giản:** Bên trái chỉ hiển thị icon nút 3 gạch ngang (`☰` — mở ngăn kéo chương trên Mobile, bật/tắt sidebar Focus Mode trên Desktop); bên phải đặt bộ chọn 4 theme (dạng pill trên Desktop, nút gọn mở popover 4 theme trên Mobile). Không nhồi nhét badge/tiêu đề gây chồng chéo trên màn hình nhỏ.
   - **Đầu ngăn kéo menu dẫn về Trang chủ (`/`)**: Khi mở menu (`☰` trên Mobile hoặc Sidebar trái trên Desktop), mục đầu tiên luôn là liên kết nổi bật **Thư viện chính (`/`)** để chuyển nhanh ra màn hình chọn 6 bộ tài liệu (`TLPI`, `ELDD`, `LDD3`, `C++ Core`, `C++ Slides`, `Rust`), ngay phía trên hộp tên bộ sưu tập và danh sách chương.
   - **Desktop:** 3 cột (Sidebar điều hướng \| Cột đọc + Breadcrumb tối giản + Prev/Next \| Sticky Scroll-Spy TOC).
   - **Mobile (`<= 820px`):** Thanh tác vụ dưới đáy gồm 3 nút cân đối (`‹ Trước` | `Mục lục` mở Bottom Sheet đề mục trong bài | `Sau ›`).
4. **Thành phần kỹ thuật sắc nét & SVG Mobile-First:**
   - **Code Block:** Tô màu tĩnh lúc build bằng **Shiki** (dual theme, không nhấp nháy), header tối giản (tên ngôn ngữ/file + nút Copy), không dùng 3 chấm giả lập macOS.
   - **Callouts phân tầng ngữ nghĩa:** `NOTE`, `INFO`, `TIP`, `IMPORTANT`, `WARNING`, `CAUTION` với thanh nhấn màu tinh tế.
   - **Inline SVG Diagram Card (Zero Horizontal Scroll):** Toàn bộ sơ đồ thiết kế theo luồng dọc từ trên xuống dưới với `viewBox` rộng tối đa `420` (`width: 100%; min-width: 0; height: auto;`), cỡ chữ lớn (`12px–17px`) và biến CSS theo 4 theme để hiển thị trọn vẹn 100% trên màn hình `360px` mà không phải cuộn ngang hay bấm phóng to.
5. **Tìm kiếm & Tiện ích cá nhân:**
   - Tìm kiếm toàn văn qua **SQLite FTS5 Search API (`/api/search`)** (`Cmd/Ctrl + K`), lọc theo bộ sưu tập, hỗ trợ đồng thời truy vấn tiếng Việt có dấu và bỏ dấu (`đ/Đ -> d` folding + `remove_diacritics 2`).
   - Lưu vị trí bài đang đọc gần nhất và trạng thái đã đọc trong `localStorage` (sẵn nền mở rộng đồng bộ DB đa thiết bị ở v2).

---

## 6. Phạm vi MVP v1, Roadmap v2 & Non-Goals

| Nhóm | Tính năng |
| :--- | :--- |
| **MVP v1** | - Lifecycle & Compiler CLI (`docs:add`, `docs:link`, `docs:remove`, `docs:sync`, `docs:sync --full`, `docs:validate`, `docs:audit`) chuẩn hóa nguồn Obsidian và kiểm định hợp đồng.<br>- Tầng cơ sở dữ liệu **Turso (libSQL + FTS5)** kèm local SQLite parity (`file:./.local/techdocs.db`) và Backend API (`GET /api/health`, `GET /api/sync/hashes`, `POST /api/sync/batch`, `GET /api/search`).<br>- Trang chủ **Thư viện chính (`/`)** hiển thị thẻ các bộ sưu tập từ DB, lối tắt "Đọc tiếp gần đây" từ `localStorage` và hộp tìm kiếm FTS5 (`Cmd/Ctrl + K`).<br>- Custom Astro SSR Reader tối giản: 4 themes (popover trên Mobile), Top Navbar chỉ với nút `☰` + Theme, đầu menu có nút **Thư viện chính (`/`)**, cỡ chữ `clamp()` tự động, Desktop 3 cột + Focus toggle, Mobile Bottom Bar 3 nút + TOC Bottom Sheet.<br>- Shiki code highlight tĩnh lúc biên dịch, KaTeX, Inline SVG luồng dọc Mobile-first (không cuộn ngang), Callout ngữ nghĩa, File Tree & Terminal Block.<br>- Bộ kiểm thử Vitest tự động + hướng dẫn quy trình mới trong skill `knowledge-web-publisher`. |
| **Roadmap v2** | - Đồng bộ tiến độ đọc, đánh dấu chương đã đọc và bookmark giữa PC và điện thoại thông qua Turso DB.<br>- Ghi chú cá nhân / Highlight đoạn văn lưu DB + Export/Import JSON.<br>- Chế độ đọc Offline (PWA / Service Worker cache bài đã mở).<br>- Pipeline hỗ trợ AI chuyển đổi bán tự động hàng loạt ASCII Map còn lại sang SVG chuẩn hóa. |
| **Non-Goals (v1)** | - Không xây dựng CMS sửa nội dung Markdown trực tiếp trên web (giữ đồng bộ 1 chiều từ Obsidian để tránh xung đột dữ liệu 2 chiều).<br>- Không dùng plugin Obsidian Git.<br>- Không tự động sửa đè các tệp gốc trong Obsidian Vault khi chưa có bước duyệt thủ công. |

---

## 7. Tiêu chí Nghiệm thu Định lượng (Acceptance Criteria)

1. **Chuẩn hóa, Toàn vẹn Dữ liệu & Đồng bộ:**
   - `100%` tài liệu biên dịch vượt qua Zod Schema validation của Sync Payload và Database.
   - `0` liên kết nội bộ bị gãy (broken internal links) trên toàn bộ bộ dữ liệu đồng bộ.
   - `0` khối YAML frontmatter Obsidian hay callout wikilink điều hướng rò rỉ ra bài đọc.
   - `100%` khối `<pre><code>` trong tài liệu mẫu chuẩn hóa là mã nguồn thực thụ (không chứa ASCII box hay cây thư mục thô).
   - Đồng bộ delta (`docs:sync`) chỉ đẩy các bản ghi có `contentHash` thay đổi và tái tạo 100% DB sạch bằng `docs:sync --full`.
2. **Chất lượng Hiển thị & Đọc thoải mái:**
   - Chuyển đổi mượt cả 4 theme (`Paper`, `Light`, `Charcoal`, `Navy`) với tương phản văn bản đạt tối thiểu WCAG AA (`>= 4.5:1`), không nhấp nháy lúc tải trang (no FOUC).
   - Độ rộng đoạn văn không vượt `72ch` ở mọi kích thước màn hình Desktop.
   - `0px` tràn ngang toàn trang (`scrollWidth <= innerWidth`) trên viewport Mobile `360px`, bao gồm toàn bộ các sơ đồ Inline SVG (hiển thị trọn vẹn 100% không cần cuộn ngang hay modal zoom).
3. **Hiệu năng & Chất lượng mã:**
   - `tsc --noEmit`, linter, và toàn bộ bộ test Vitest (bao gồm DB/API tests trên local SQLite) đạt `100%` pass.
   - Production build Astro SSR (`@astrojs/vercel`) hoàn tất với `0` lỗi.

---

## 8. Mẫu Đối chiếu Vàng (Golden Sample Reference)

Trước khi khóa đặc tả kỹ thuật (`specs/02-spec.md`) và viết code hệ thống, một cặp mẫu chuẩn đã được biên soạn thủ công trực tiếp từ chương thực tế `20_Languages_Dev/Rust/02_Ownership_Borrowing_Slices.md`:

- **Markdown đã chuẩn hóa:** [02_ownership_borrowing_slices.standardized.md](file:///c:/Users/vuman/Documents/Obsidian%20Vault/60_Apps_Tools/tech_docs_web/specs/golden/02_ownership_borrowing_slices.standardized.md)
- **Bản xem trước HTML + SVG + 4 Themes tương tác:** [02_ownership_borrowing_slices.preview.html](file:///c:/Users/vuman/Documents/Obsidian%20Vault/60_Apps_Tools/tech_docs_web/specs/golden/02_ownership_borrowing_slices.preview.html)

---

## 9. Chốt Cổng Kiểm soát (Human Gate #1)

Sau khi mở trực tiếp [02_ownership_borrowing_slices.preview.html](file:///c:/Users/vuman/Documents/Obsidian%20Vault/60_Apps_Tools/tech_docs_web/specs/golden/02_ownership_borrowing_slices.preview.html) trên trình duyệt (cả Desktop và Mobile `360px`) và kiểm tra 4 theme (`Paper`, `Light`, `Charcoal`, `Navy`), navbar tối giản nút `☰`, hai sơ đồ Inline SVG hiển thị trọn vẹn không cuộn ngang cùng Bottom Bar 3 nút:

- Xác nhận duyệt `specs/01-intent.md` để chuyển sang **Bước 2 (Thiết kế Kiến trúc `specs/02-spec.md` + Kế hoạch Atomic Tasks `specs/03-implementation-plan.md`)**.
- Hoặc chỉ rõ các điểm cần tinh chỉnh về màu sắc, nhịp chữ, cách chuẩn hóa Markdown để cập nhật ngay vào tài liệu Intent trước khi thiết kế hệ thống.

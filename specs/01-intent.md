# 01 — Plan & Intent: Tái thiết kế TechDocs Web Reader (v4)

> **Trạng thái:** Chờ phê duyệt tại **Human Gate #1**  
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

| ID | Tên bộ sưu tập | Đường dẫn nguồn trong Obsidian Vault | Sắp xếp |
| :--- | :--- | :--- | :--- |
| `tlpi` | The Linux Programming Interface (TLPI) | `10_Embedded_Systems/Embedded_Linux/linux_programming_interface_book` | `chapter` |
| `eldd` | Essential Linux Device Drivers (ELDD) | `10_Embedded_Systems/Embedded_Linux/essential_linux_device_drivers_book` | `chapter` |
| `ldd3` | Linux Device Drivers 3rd Edition (LDD3) | `10_Embedded_Systems/Embedded_Linux/linux_device_drivers_3rd_book` | `chapter` |
| `cpp` | C++ Core & Embedded Architecture | `20_Languages_Dev/C++/knowledge_summary/knowledge` (+ `learn_summary.md`) | `numeric` |
| `cpp_slide` | C++ Training Slides | `20_Languages_Dev/C++/slide` (đệ quy) | `numeric` |
| `rust` | Rust Systems Programming | `20_Languages_Dev/Rust` (đệ quy) | `numeric` |
| `knowledge_notes` | Tri Thức Kỹ Thuật (`00_Knowledge_Web`) | `00_Knowledge_Web` (tự động phát hiện) | `numeric` |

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

## 4. Định hướng Kiến trúc & Quy trình Xuất bản

```
[Obsidian Vault / NTFS Junctions]
        │  (Read-only ingestion)
        ▼
[Tầng 1: Compiler CLI — TypeScript + unified/remark/rehype + Shiki + KaTeX + Zod]
        │  - Strip Obsidian noise (YAML tags/aliases, nav wikilink callouts)
        │  - AST parsing & validation (0 broken fences, 0 broken links)
        │  - Emit Canonical HTML + manifest.json + assets
        ▼
[compiled/ — Commit vào Git]
        │
        ▼
[Tầng 2: Static Web Reader — Custom Astro + Pagefind]
        │  - mode: "article"    -> Render trực tiếp vào DOM (Zero iframe)
        │  - mode: "standalone" -> Khung cách ly cho HTML+SVG micro-apps tương tác
        ▼
[Vercel Production Static Deployment]
```

---

## 5. Định hướng UI/UX & Công thái học Đọc Dài hạn

Tổng hợp từ 5 hệ quy chiếu (*Rust Book*, *LearnCpp*, *Crafting Interpreters*, *React.dev*, *Fumadocs/Starlight*):

1. **4 Theme đọc chống lóa (Anti-Halation):**
   - `Paper` (mặc định ban ngày — nền giấy ấm `#F7F4EC`, chữ `#1F2328`).
   - `Light` (nền trắng dịu `#FCFCFD`, chữ `#111827`).
   - `Charcoal` (mặc định ban đêm — nền than chì `#14161A`, chữ `#E2E5EB`, giảm đậm quang học nhẹ).
   - `Navy` (đọc đêm trầm — nền `#151B26`, chữ `#D8DEE9`).
2. **Typography cho Tiếng Việt & Kỹ thuật:**
   - Độ rộng cột văn bản khóa ở `68ch` (ngưỡng vàng `65ch–72ch`), `line-height: 1.72` cho thân bài; khối code/diagram/bảng được phép mở rộng nhẹ trong khung chứa.
   - Nút chuyển nhanh **Sans** (`Be Vietnam Pro` / `Inter`) và **Serif** (`Lora` cho cảm giác đọc sách in).
   - 4 nấc cỡ chữ (`15px / 16.5px / 18px / 20px`) lưu vào `localStorage`.
3. **Bố cục thích ứng & Focus Mode:**
   - **Desktop:** 3 cột (Sidebar điều hướng \| Cột đọc + Breadcrumb + Prev/Next \| Sticky Scroll-Spy TOC) + nút **Focus/Zen Mode** ẩn hai biên để tập trung hoàn toàn vào văn bản.
   - **Mobile (`<= 960px`):** Thanh tác vụ dưới đáy trong vùng ngón cái (`Trước`, `Mục lục`, `Giao diện`, `Sau`) + Bottom Sheet trượt mượt.
4. **Thành phần kỹ thuật sắc nét:**
   - **Code Block:** Tô màu tĩnh lúc build bằng **Shiki** (dual theme, không nhấp nháy), header tối giản (tên ngôn ngữ/file + nút Copy), không dùng 3 chấm giả lập macOS.
   - **Callouts phân tầng ngữ nghĩa:** `NOTE`, `INFO`, `TIP`, `IMPORTANT`, `WARNING`, `CAUTION` với thanh nhấn màu tinh tế.
   - **Inline SVG Diagram Card:** Sử dụng biến CSS theo theme nên đổi sắc độ tức thì khi chuyển 4 theme, đi kèm nút **Phóng to (Lightbox Zoom)** để xem chi tiết trên màn hình nhỏ.
5. **Tìm kiếm & Tiện ích cá nhân:**
   - Tìm kiếm toàn văn tĩnh bằng **Pagefind** (`Cmd/Ctrl + K`), lọc theo bộ sưu tập, hỗ trợ từ khóa tiếng Việt.
   - Lưu vị trí bài đang đọc gần nhất và trạng thái đã đọc trong `localStorage`.

---

## 6. Phạm vi MVP v1, Roadmap v2 & Non-Goals

| Nhóm | Tính năng |
| :--- | :--- |
| **MVP v1** | - Compiler CLI chuẩn hóa nguồn Obsidian + validator (`sources.json`, `manifest.json`, broken-link check, fence check).<br>- Custom Astro Static Reader hỗ trợ 4 themes, Sans/Serif, 4 cỡ chữ, Focus Mode, Desktop 3 cột, Mobile Thumb-Zone Bottom Bar.<br>- Shiki code highlight tĩnh, KaTeX tĩnh, Inline SVG + Lightbox Zoom, Callout ngữ nghĩa, File Tree & Terminal Block.<br>- Pagefind Full-Text Search (`Cmd/Ctrl + K`) và lưu lịch sử bài gần nhất.<br>- Bộ kiểm thử Vitest tự động + hướng dẫn quy trình mới trong skill `knowledge-web-publisher`. |
| **Roadmap v2** | - Ghi chú cá nhân / Highlight đoạn văn lưu local + Export/Import JSON.<br>- Theo dõi % tiến độ hoàn thành theo từng bộ sách.<br>- Chế độ đọc Offline (PWA / Service Worker).<br>- Pipeline hỗ trợ AI chuyển đổi bán tự động hàng loạt ASCII Map còn lại sang SVG chuẩn hóa. |
| **Non-Goals (v1)** | - Không xây dựng Backend/Database/Đăng nhập người dùng.<br>- Không biên tập nội dung Markdown trực tiếp trên trình duyệt.<br>- Không tự động sửa đè các tệp gốc trong Obsidian Vault khi chưa có bước duyệt thủ công. |

---

## 7. Tiêu chí Nghiệm thu Định lượng (Acceptance Criteria)

1. **Chuẩn hóa & Toàn vẹn dữ liệu:**
   - `100%` tài liệu biên dịch vượt qua Zod Schema validation của `manifest.json`.
   - `0` liên kết nội bộ bị gãy (broken internal links) trong `compiled/`.
   - `0` khối YAML frontmatter Obsidian hay callout wikilink điều hướng rò rỉ ra bài đọc.
   - `100%` khối `<pre><code>` trong tài liệu mẫu chuẩn hóa là mã nguồn thực thụ (không chứa ASCII box hay cây thư mục thô).
2. **Chất lượng Hiển thị & Đọc thoải mái:**
   - Chuyển đổi mượt cả 4 theme (`Paper`, `Light`, `Charcoal`, `Navy`) với tương phản văn bản đạt tối thiểu WCAG AA (`>= 4.5:1`), không nhấp nháy lúc tải trang (no FOUC).
   - Độ rộng đoạn văn không vượt `72ch` ở mọi kích thước màn hình Desktop; không phát sinh cuộn ngang toàn trang (`overflow-x`) trên viewport Mobile `360px`.
3. **Hiệu năng & Chất lượng mã:**
   - `tsc --noEmit`, linter, và toàn bộ bộ test Vitest đạt `100%` pass.
   - Production build Astro + Pagefind hoàn tất với `0` lỗi và sẵn sàng deploy tĩnh trên Vercel.

---

## 8. Mẫu Đối chiếu Vàng (Golden Sample Reference)

Trước khi khóa đặc tả kỹ thuật (`specs/02-spec.md`) và viết code hệ thống, một cặp mẫu chuẩn đã được biên soạn thủ công trực tiếp từ chương thực tế `20_Languages_Dev/Rust/02_Ownership_Borrowing_Slices.md`:

- **Markdown đã chuẩn hóa:** [02_ownership_borrowing_slices.standardized.md](file:///c:/Users/vuman/Documents/Obsidian%20Vault/60_Apps_Tools/tech_docs_web/specs/golden/02_ownership_borrowing_slices.standardized.md)
- **Bản xem trước HTML + SVG + 4 Themes tương tác:** [02_ownership_borrowing_slices.preview.html](file:///c:/Users/vuman/Documents/Obsidian%20Vault/60_Apps_Tools/tech_docs_web/specs/golden/02_ownership_borrowing_slices.preview.html)

---

## 9. Chốt Cổng Kiểm soát (Human Gate #1)

Sau khi mở trực tiếp [02_ownership_borrowing_slices.preview.html](file:///c:/Users/vuman/Documents/Obsidian%20Vault/60_Apps_Tools/tech_docs_web/specs/golden/02_ownership_borrowing_slices.preview.html) trên trình duyệt và kiểm tra 4 theme (`Paper`, `Light`, `Charcoal`, `Navy`), chế độ `Sans`/`Serif`, `Focus Mode`, `Inline SVG` cùng modal phóng to:

- Xác nhận duyệt `specs/01-intent.md` để chuyển sang **Bước 2 (Thiết kế Kiến trúc `specs/02-spec.md` + Kế hoạch Atomic Tasks `specs/03-implementation-plan.md`)**.
- Hoặc chỉ rõ các điểm cần tinh chỉnh về màu sắc, nhịp chữ, cách chuẩn hóa Markdown để cập nhật ngay vào tài liệu Intent trước khi thiết kế hệ thống.

# 02 — System Architecture & Technical Specification (v4)

> **Trạng thái:** Chờ phê duyệt tại **Human Gate #2**  
> **Căn cứ:** [AGENTS.md](../AGENTS.md) và [01-intent.md](./01-intent.md)

---

## 1. Tổng quan Kiến trúc 2 Tầng & Cấu trúc Repository

Hệ thống sử dụng mô hình **Single-Root TypeScript + Astro Workspace** để triển khai 0-config lên Vercel, dùng chung một cấu hình `tsconfig.json`, `biome.json` và `vitest.config.ts`, tránh hoàn toàn lỗi symlink trên Windows khi dùng monorepo.

```text
tech_docs_web/
├── AGENTS.md                        # Context Root & Hard Guardrails
├── package.json                     # Scripts thống nhất: compile, validate, test, typecheck, lint, dev, build
├── tsconfig.json                    # TypeScript strict mode
├── biome.json                       # Formatter (Allman brace cho TS/JS/CSS) & Linter
├── vitest.config.ts                 # Test runner cho Tầng 1 & Contract tests
├── astro.config.mjs                 # Astro static output + Pagefind post-build
├── vercel.json                      # Cache headers & cleanUrls cho static output
├── sources.config.json              # Cấu hình 7 nguồn Obsidian Vault (Zod-validated)
│
├── specs/                           # Single Source of Truth (Spec-Driven SDLC)
│   ├── 01-intent.md
│   ├── 02-spec.md
│   ├── 03-implementation-plan.md
│   └── golden/                      # Cặp mẫu đối chiếu được duyệt tại Gate #1
│
├── diagrams/                        # Kho Inline SVG theme-aware tách riêng theo collection
│   └── <collection>/<diagram_id>.svg
│
├── compiler/                        # TẦNG 1: Content Compiler & Validator CLI (TypeScript)
│   ├── schemas.ts                   # Zod schemas cho SourcesConfig, Manifest, DocEntry
│   ├── scanner.ts                   # Quét file an toàn (hỗ trợ Windows NTFS Junction + cycle guard)
│   ├── normalizer.ts                # Chuẩn hóa Obsidian Markdown & sửa dị thường PDF
│   ├── classifier.ts                # Phân loại fenced blocks: source-code | file-tree | terminal | ascii-diagram
│   ├── diagrams.ts                  # Nạp & kiểm định SVG từ diagrams/ (viewBox <= 420)
│   ├── markdown.ts                  # unified/remark/rehype + Shiki + KaTeX -> Canonical HTML
│   ├── validator.ts                 # Contract Gate: kiểm tra schema, DOM sạch, broken links
│   └── cli.ts                       # Lệnh: compile, validate, audit
│
├── compiled/                        # HỢP ĐỒNG DỮ LIỆU TRUNG GIAN (commit lên Git)
│   ├── manifest.json                # Chỉ mục chuẩn hóa cho Tầng 2
│   ├── assets/                      # Ảnh/tài nguyên copy từ nguồn
│   └── docs/<collection>/<slug>.html # Canonical HTML fragments (mode: "article")
│
├── public/                          # Tài sản tĩnh serve nguyên bản bởi Astro
│   └── standalone/<col>/<slug>.html # Tài liệu mode: "standalone" (từ 00_Knowledge_Web HTML+SVG)
│
├── src/                             # TẦNG 2: Custom Astro Static Reader
│   ├── lib/manifest.ts              # Đọc compiled/manifest.json & HTML fragments lúc build
│   ├── styles/
│   │   ├── tokens.css               # 4 Anti-Halation themes (paper, light, charcoal, navy)
│   │   ├── reader.css               # Layout 3 cột, measure 68ch, SVG cards, code/callout/tree/terminal
│   │   └── mobile.css               # <= 820px drawer, theme popover, bottom bar 3 nút, TOC sheet
│   ├── layouts/ReaderLayout.astro   # Base HTML + Anti-FOUC inline theme script + Pagefind trigger
│   ├── components/
│   │   ├── Topbar.astro             # Bên trái: nút ☰ (+ brand desktop); Bên phải: 4 themes / popover
│   │   ├── Sidebar.astro            # Nút "Thư viện chính (/)" ở đầu menu + danh sách chương
│   │   ├── TocRight.astro           # Sticky Scroll-Spy TOC (Desktop) + TOC Bottom Sheet (Mobile)
│   │   ├── MobileBottomBar.astro    # 3 nút: ‹ Trước | Mục lục | Sau ›
│   │   ├── SearchModal.astro        # Pagefind UI (Cmd/Ctrl + K) lọc theo collection
│   │   └── CollectionCard.astro     # Thẻ bộ sưu tập trên Trang chủ (/)
│   └── pages/
│       ├── index.astro              # Trang chủ Thư viện chính (/)
│       ├── [collection]/index.astro # Mục lục chi tiết từng bộ sưu tập
│       ├── [collection]/[slug].astro# Trang đọc bài viết
│       └── 404.astro                # Trang điều hướng dự phòng về /
│
└── tests/                           # Bộ kiểm thử Vitest (Unit + Fixture + Contract)
```

---

## 2. Kiến trúc Định tuyến URL & Luồng Điều hướng

| Tuyến URL | Vai trò | Thành phần hiển thị |
| :--- | :--- | :--- |
| `/` | **Thư viện chính (Main Hub)** | Topbar (`☰` mở drawer tất cả bộ sưu tập hoặc Focus; phải là chọn 4 theme), ô kích hoạt tìm kiếm Pagefind (`Cmd/Ctrl + K`), thẻ **"Đọc tiếp gần đây"** (đọc từ `localStorage`), và lưới 7 bộ sưu tập (icon, tag, tên, mô tả, tổng số chương). |
| `/<collection>/` | **Mục lục Bộ sưu tập** | Breadcrumb `Thư viện chính / <Bộ sưu tập>`, mô tả bộ tài liệu, và danh sách đánh số toàn bộ các chương (liên kết tới `/<collection>/<slug>/`). |
| `/<collection>/<slug>/` | **Trang đọc bài viết** | Bố cục 3 cột Desktop / 1 cột Mobile. Mở menu (`☰`) hiển thị nút **`Thư viện chính` (`/`)** ở dòng đầu tiên, tiếp đến hộp tên bộ sưu tập (bấm vào dẫn về `/<collection>/`) và danh sách chương của bộ hiện tại. |
| `/standalone/<col>/<slug>.html` | **Bài HTML+SVG độc lập** | Serve trực tiếp cho nguồn `mode: "standalone"`, đính kèm dải header tối giản quay về `/` và đồng bộ `data-theme` từ `localStorage`. |
| `/404` | **Không tìm thấy trang** | Thông báo gọn kèm nút quay về `/`. |

---

## 3. Lược đồ Dữ liệu & Zod Schemas (`compiler/schemas.ts`)

Mọi cấu hình đầu vào và dữ liệu trung gian đều được kiểm định bằng **Zod**. Build sẽ dừng ngay nếu sai schema.

### 3.1 `SourcesConfig` (`sources.config.json`)

```typescript
interface CollectionSourceConfig
{
    id: string;                 // slug chuẩn: ^[a-z0-9_]+$
    title: string;              // Tên hiển thị trên UI
    icon: string;
    tag: string;
    description: string;
    sourceDir: string;          // Đường dẫn tương đối từ vaultRoot
    sort: "chapter" | "numeric" | "alpha";
    recursive: boolean;
    skipFiles: string[];
    extraFiles?: Array<{
        path: string;
        slug: string;
        tag?: string;
        prepend?: boolean;
    }>;
}

interface SourcesConfig
{
    vaultRoot: string;
    autoDiscover: {
        enabled: boolean;
        root: string;           // "00_Knowledge_Web"
        defaultCollectionId: string; // "knowledge_notes"
    };
    collections: CollectionSourceConfig[];
}
```

### 3.2 `Manifest` (`compiled/manifest.json`)

```typescript
interface TocHeading
{
    level: 2 | 3;
    id: string;
    text: string;
}

interface DocEntry
{
    id: string;                 // "<collectionId>/<slug>"
    collectionId: string;
    slug: string;               // ^[a-z0-9_\-]+$ (lowercase, chuẩn URL)
    order: number;              // Thứ tự chương sau khi sort
    chapterLabel: string;       // VD: "02", "Ch03", "00"
    title: string;              // Đã normalize (Title Case + giữ acronyms)
    tag: string;
    mode: "article" | "standalone";
    canonicalFile: string;      // "docs/<collectionId>/<slug>.html" hoặc "standalone/..."
    headings: TocHeading[];     // Dùng cho Sticky TOC & Mobile TOC Sheet
    sourceRelPath: string;      // Đường dẫn nguồn để truy vết
    contentHash: string;        // SHA-256 của nội dung đầu vào chuẩn hóa
    asciiPendingCount: number;  // Số khối ASCII chưa chuyển sang SVG
    brokenFenceCount: number;   // Số fence lỗi phát hiện được
    prevSlug: string | null;
    nextSlug: string | null;
}

interface CollectionSummary
{
    id: string;
    title: string;
    icon: string;
    tag: string;
    description: string;
    docCount: number;
    firstSlug: string;
}

interface Manifest
{
    schemaVersion: 1;
    generatedAt: string;        // ISO-8601
    buildVersion: string;       // Short hash của toàn bộ nội dung
    collections: CollectionSummary[];
    docs: DocEntry[];
    stats: {
        totalCollections: number;
        totalDocs: number;
        articleDocs: number;
        standaloneDocs: number;
        asciiPendingTotal: number;
    };
}
```

---

## 4. Pipeline Tầng 1 — Content Compiler (`compiler/`)

Luồng xử lý tuần tự cho mỗi tệp nguồn:

```text
[Source .md / .html]
   │
   ├──(.html)──► Kiểm tra có custom <script> tương tác?
   │                ├── Có  ──► mode: "standalone" -> copy vào public/standalone/
   │                └── Không ──► extract body sạch -> mode: "article"
   │
   └──(.md)────► 1. normalizer.ts (Strip Obsidian + PDF noise + Normalize Title)
                    │
                    ▼
                 2. classifier.ts (Phân loại mọi khối ``` fence)
                    ├── source-code   ──► Shiki dual-theme highlight
                    ├── file-tree     ──► <div class="file-tree">
                    ├── terminal      ──► <div class="terminal-block">
                    └── ascii-diagram ──► Tìm SVG trong diagrams/<col>/<id>.svg
                                          ├── Có    ──► <figure class="diagram-card"> (Inline SVG)
                                          └── Chưa  ──► <figure class="ascii-diagram"> + tăng asciiPendingCount
                    │
                    ▼
                 3. markdown.ts (unified + remark-parse + remark-gfm + remark-math
                                 + remark-directive + callout + link resolver
                                 + remark-rehype + rehype-katex + rehype-stringify)
                    │
                    ▼
                 4. validator.ts (Contract Gate) ──► compiled/docs/<col>/<slug>.html
```

### 4.1 Quy tắc Chuẩn hóa (`normalizer.ts`)

1. **Loại bỏ YAML Frontmatter Obsidian:** Xóa sạch khối `--- ... ---` ở đầu tệp (`tags`, `aliases`, metadata tìm kiếm nội bộ Obsidian).
2. **Loại bỏ Callout điều hướng Wikilink:** Xóa khối `> [!INFO] Liên kết Lộ trình` (hoặc `> [!NOTE] Mục lục...`) nằm trong 15 dòng đầu khi nội dung chỉ chứa `[[...]]` liên kết tới `Roadmap` / `Trước` / `Tiếp theo`.
3. **Loại bỏ nhiễu trích xuất PDF:**
   - Xóa bảng mục lục có cột toàn số trang in đầu chương (pattern: `| Trong Chương Này | |` kèm các dòng kết thúc bằng `| <số> |` ở đầu bài ELDD).
   - Chuẩn hóa liên kết neo chết dạng `[Mục 3.4](#page-27-0)` về text sạch `Mục 3.4` (không để link dẫn vào neo không tồn tại).
4. **Phát hiện Fence gãy:** Đánh dấu các dòng heading giả dạng `## include <...>` hoặc số lượng mở/đóng ` ``` ` lẻ để `validator.ts` báo lỗi rõ file & số dòng.
5. **Chuẩn hóa Tiêu đề H1:** Xóa emoji đầu dòng và tiền tố khóa học thừa (`Khóa học C++:`, `BÀI GIẢNG 11:`), chuyển chuỗi ALL-CAPS (`> 75%` chữ hoa) sang Title Case thông minh nhưng bảo toàn danh sách từ viết tắt kỹ thuật (`API`, `CPU`, `DMA`, `ECU`, `ELF`, `FFI`, `GCC`, `GDB`, `HAL`, `IPC`, `MCU`, `OS`, `POSIX`, `RAII`, `RTOS`, `STM32`, `TCP/IP`, `UART`, `USB`, `UTF-8`...).

### 4.2 Quy tắc Phân loại Fenced Blocks (`classifier.ts`)

| Loại khối | Điều kiện nhận diện tất định | HTML đầu ra |
| :--- | :--- | :--- |
| **`source-code`** | Nhãn ngôn ngữ thuộc danh sách mã nguồn thực thụ (`c`, `cpp`, `c++`, `h`, `hpp`, `rust`, `rs`, `python`, `py`, `bash`, `sh`, `zsh`, `powershell`, `toml`, `cmake`, `makefile`, `json`, `yaml`, `yml`, `asm`, `sql`, `ts`, `js`, `html`, `css`, `xml`, `diff`) **và không chứa** ký tự vẽ hộp `┌┐└┘├┤┬┴┼╔╗╚╝`. | `<div class="code-block">` (Shiki static highlight + nút Copy, không có 3 chấm macOS giả). |
| **`file-tree`** | Nhãn `text`/`tree`/rỗng và chứa mẫu nhánh thư mục (`├──`, `└──`, `│   `). | `<div class="file-tree"><pre>...</pre></div>` (font monospace đồng đều, không highlight giả). |
| **`terminal-block`** | Nhãn `console`/`shell-session`/`output` hoặc nhãn `text`/rỗng mà nội dung khớp prompt terminal (`^% `, `^root# `, `^\$ `) hoặc nhật ký kernel (`Linux version `, `BIOS-e820:`, `insmod`). | `<div class="terminal-block">` (nhãn `OUTPUT / SHELL`, phân biệt trực quan với mã nguồn). |
| **`ascii-diagram`** | Chứa ký tự vẽ khung (`┌`, `┐`, `└`, `┘`, `─`, `│`, `╔`, `╗`, `+---+`, `|...|` lặp nhiều dòng) hoặc directive `:::diagram{id="..." title="..."}`. | Nếu có file tương ứng trong `diagrams/<col>/<id>.svg`: nhúng Inline `<svg viewBox="0 0 <=420 ...">` trong `<figure class="diagram-card">`. Nếu chưa vẽ SVG: xuất `<figure class="ascii-diagram">` với cảnh báo `asciiPendingCount` để nâng cấp dần. |

---

## 5. Hợp đồng Canonical HTML (`compiled/docs/`)

Mọi tệp trong `compiled/docs/<collection>/<slug>.html` (chế độ `mode: "article"`) phải tuân thủ tuyệt đối các ràng buộc sau:

1. **Là HTML fragment sạch, không phải tài liệu đầy đủ:** Cấm chứa `<!DOCTYPE>`, `<html>`, `<head>`, `<body>`, `<style>`, `<script>`, `<iframe>`.
2. **Container gốc chuẩn:** Bọc trong `<div class="canonical-article" data-pagefind-body>` để Pagefind đánh chỉ mục toàn văn 100% nội dung bài viết (bỏ qua sidebar/header/footer).
3. **Heading & ID nhất quán:** Đúng 1 thẻ `<h1>` ở đầu; mọi `<h2>` và `<h3>` đều có thuộc tính `id="..."` duy nhất không trùng lặp, khớp với `headings[]` trong `manifest.json`.
4. **Cấm thông tin thừa:** Không chứa chỉ số thời gian đọc (`~N phút đọc`), không chứa `yaml` frontmatter, không chứa liên kết `[[wikilink]]` chưa phân giải.
5. **Inline SVG chuẩn Mobile-First:** Mọi thẻ `<svg>` nhúng bên trong phải có `viewBox="0 0 W H"` với `W <= 420`, sử dụng biến CSS theo theme (`var(--accent)`, `var(--text-primary)`, `var(--bg-surface)`...), và không dùng thuộc tính `width`/`height` cứng vượt khung.

---

## 6. Hệ thống Giao diện & Design Tokens (`src/styles/`)

Kế thừa trực tiếp bản mẫu đã duyệt tại **Human Gate #1** ([02_ownership_borrowing_slices.preview.html](./golden/02_ownership_borrowing_slices.preview.html)):

### 6.1 Bảng 4 Theme Chống lóa (Anti-Halation Tokens)

| Token | `paper` (Mặc định) | `light` | `charcoal` | `navy` |
| :--- | :--- | :--- | :--- | :--- |
| `--bg-page` | `#F7F4EC` | `#FCFCFD` | `#14161A` | `#151B26` |
| `--bg-surface` | `#EFECE2` | `#F3F4F6` | `#1B1E24` | `#1C2433` |
| `--bg-card` | `#FBF9F4` | `#FFFFFF` | `#181B20` | `#19202D` |
| `--bg-code` | `#F1EDE3` | `#F6F8FA` | `#101216` | `#111620` |
| `--text-primary` | `#1F2328` | `#111827` | `#E2E5EB` | `#D8DEE9` |
| `--text-secondary` | `#484F58` | `#374151` | `#B4BCC9` | `#AEB8CA` |
| `--text-muted` | `#656D76` | `#6B7280` | `#848D9C` | `#7F8BA1` |
| `--accent` | `#B45309` | `#2563EB` | `#60A5FA` | `#88C0D0` |
| `--body-weight` | `400` | `400` | `380` | `380` |

### 6.2 Cơ chế Anti-FOUC & Kiểm soát Typography

- Script đồng bộ đặt ở `<head>` đọc `localStorage.getItem('techdocs_theme') || 'paper'` và gán `data-theme` lên `<html>` trước khi trình duyệt paint khung hình đầu tiên.
- **Typography:** Duy nhất `Be Vietnam Pro` (văn bản) + `JetBrains Mono` (code & nhãn monospace), cỡ chữ thân bài `clamp(15.5px, 0.35vw + 14.5px, 17px)`, `line-height: 1.72`, `max-width: 68ch`.
- **Shiki Dual-Theme CSS:** Shiki sinh token inline CSS variables (`--shiki-light`, `--shiki-dark`); `tokens.css` ánh xạ các biến này về `paper`/`light` (nền sáng) và `charcoal`/`navy` (nền tối) nên đổi màu syntax tức thì bằng CSS thuần.
- **Mobile (`<= 820px`):** Topbar chỉ gồm nút `☰` bên trái và nút chọn Theme gọn mở popover bên phải; thanh đáy 3 nút (`‹ Trước` | `Mục lục` | `Sau ›`); `0px` tràn ngang toàn trang trên viewport `360px`.

---

## 7. Chiến lược Kiểm thử & Cổng Nghiệm thu (Verification Gates)

1. **Static Guards:** `tsc --noEmit` (0 lỗi), `biome check` (0 lỗi/warning).
2. **Unit & Fixture Tests (`vitest run`):**
   - `normalizer.test.ts`: kiểm tra xóa YAML Obsidian, callout wikilink, bảng trang ELDD, anchor chết TLPI, giữ nguyên thuật ngữ viết tắt khi Title Case.
   - `classifier.test.ts`: phân biệt chính xác `source-code`, `file-tree`, `terminal-block`, `ascii-diagram`.
   - `markdown.test.ts` & `validator.test.ts`: kiểm tra đầu ra Canonical HTML không rò rỉ tag cấm, Shiki render đúng, KaTeX render đúng, SVG `viewBox <= 420`.
3. **Full Vault Contract Gate (`npm run validate`):** Biên dịch toàn bộ 7 bộ nguồn từ Obsidian Vault, kiểm định Zod schema 100% pass và `0` broken internal links.
4. **Production Build & Search Index (`npm run build`):** Chạy `astro build` + `pagefind --site dist`, xác minh thư mục `dist/` sinh đủ các route `/`, `/<collection>/`, `/<collection>/<slug>/` và chỉ mục `_pagefind/`.

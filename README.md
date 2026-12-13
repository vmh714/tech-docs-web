# TechDocs Web Reader (v4 · Kiến trúc A + C)

Hệ thống đọc tài liệu kỹ thuật cá nhân đồng bộ một chiều từ **Obsidian Vault** lên **Vercel Edge + Turso (libSQL/FTS5)** thông qua **Local TypeScript Compiler & Lifecycle CLI**.

---

## 1. Tổng quan Kiến trúc 3 tầng (A + C)

Hệ thống tách bạch rõ nguồn chân lý nội dung, trình biên dịch cục bộ, lớp lưu trữ Edge và giao diện đọc SSR:

1. **Nguồn chân lý — Obsidian Vault:** Toàn bộ tài liệu `.md` và trang tương tác `.html` nằm nguyên bản trong Obsidian Vault (hỗ trợ liên kết thư mục ngoài qua Windows NTFS Junction).
2. **Tầng 1 — Local Compiler & Lifecycle CLI (`compiler/`):**
   - Chạy cục bộ bằng TypeScript strict trên Node.js (`tsx compiler/cli.ts`).
   - Chuẩn hóa Obsidian Markdown → AST (`unified` / `remark` / `rehype` + Shiki dual-theme + KaTeX) → Kiểm định hợp đồng Zod & Canonical HTML → Tính Delta theo `SHA-256` để đẩy lên API hoặc DB cục bộ.
   - Không commit HTML biên dịch hay tệp `.db` cục bộ vào Git; kho dữ liệu Production có thể tái tạo 100% bất kỳ lúc nào qua `sync --full`.
3. **Tầng 2 — Backend Sync/Search API & Turso libSQL/FTS5 (`db/`, `src/pages/api/`):**
   - Dùng chung `@libsql/client` cho cả SQLite cục bộ (`file:./.local/techdocs.db`) và Turso Edge (`libsql://`).
   - Hỗ trợ tìm kiếm toàn văn tiếng Việt có dấu và không dấu qua bảng ảo SQLite **FTS5** (`docs_fts`) và chuẩn hóa NFC/folding (`src/lib/vietnamese.ts`).
   - Đồng bộ một chiều qua `GET /api/sync/hashes` và `POST /api/sync/batch` xác thực bằng `Bearer SYNC_API_KEY` (`timingSafeEqual`).
4. **Tầng 3 — Astro SSR Reader (`src/`):**
   - Triển khai bằng Astro (`output: "server"`, `@astrojs/vercel`), 4 giao diện Anti-Halation (`paper`, `light`, `charcoal`, `navy`), render trực tiếp bài viết (`mode: "article"`) vào DOM (không dùng `<iframe>`), hỗ trợ SVG dọc Mobile-First (`viewBox` rộng `<= 420`) và HTTP Edge Cache (`s-maxage=30, stale-while-revalidate=300`).

---

## 2. Chạy phát triển cục bộ (Quick Local Dev)

```powershell
# 1. Tạo tệp biến môi trường cục bộ
Copy-Item .env.example .env

# 2. Cài đặt dependencies
npm install

# 3. Khởi tạo schema SQLite & FTS5 tại .local/techdocs.db
npm run db:migrate

# 4. Biên dịch toàn bộ Vault và đồng bộ vào DB cục bộ
npx tsx compiler/cli.ts sync --local --full

# 5. Khởi chạy Astro SSR dev server (http://localhost:4321)
npm run dev
```

*(Trên bash/macOS/Linux, thay bước 1 bằng `cp .env.example .env`.)*

---

## 3. Hướng dẫn đăng ký & cấu hình Turso + Vercel (4 bước)

### Bước 1: Cài đặt & xác thực Turso CLI

- Đăng ký tài khoản miễn phí tại `https://turso.tech` bằng GitHub hoặc cài đặt Turso CLI.
- Đăng nhập từ terminal:

```bash
turso auth signup   # Nếu chưa có tài khoản
turso auth login    # Nếu đã có tài khoản
```

### Bước 2: Tạo Database và lấy URL + Auth Token

```bash
# Tạo database mới mang tên techdocs
turso db create techdocs

# Lấy TURSO_DATABASE_URL (dạng libsql://techdocs-<org>.turso.io)
turso db show techdocs --url

# Sinh TURSO_AUTH_TOKEN có quyền đọc/ghi
turso db tokens create techdocs
```

### Bước 3: Sinh khóa bảo mật ngẫu nhiên cho `SYNC_API_KEY`

Sinh chuỗi hex 64 ký tự (256-bit) bằng Node.js:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### Bước 4: Cấu hình Vercel, Deploy & Đồng bộ Production

1. Mở **Vercel Project Settings → Environment Variables**, khai báo đủ 3 biến cho môi trường Production:
   - `TURSO_DATABASE_URL`: giá trị `libsql://...` từ Bước 2.
   - `TURSO_AUTH_TOKEN`: token từ Bước 2.
   - `SYNC_API_KEY`: khóa ngẫu nhiên từ Bước 3.
2. Deploy dự án lên Vercel (qua Git push hoặc `vercel --prod`).
   - *Lưu ý:* Trước khi đồng bộ lần đầu hoặc khi chưa chạy migration trên Turso, cần chạy `npm run db:migrate` với `TURSO_DATABASE_URL` và `TURSO_AUTH_TOKEN` trỏ vào Production DB để tạo bảng `collections`, `docs`, `docs_fts`, `sync_meta`.
3. Cập nhật `.env` cục bộ với URL Production và khóa đồng bộ (`SYNC_API_URL` được `compiler/cli.ts` đọc mặc định; nếu dùng `SYNC_TARGET_URL` theo `.env.example`, cần khai báo thêm `SYNC_API_URL` hoặc truyền cờ `--target`):

```env
SYNC_TARGET_URL="https://<domain>.vercel.app"
SYNC_API_URL="https://<domain>.vercel.app"
SYNC_API_KEY="<chuoi-64-ky-tu-o-buoc-3>"
```

4. Đẩy toàn bộ kho tri thức từ Obsidian Vault lên Production trong vài giây:

```bash
npx tsx compiler/cli.ts sync --full
```

*(Hoặc truyền trực tiếp qua cờ CLI: `npx tsx compiler/cli.ts sync --target https://<domain>.vercel.app --full`.)*

---

## 4. Tham chiếu CLI Vòng đời Nội dung hàng ngày

| Lệnh | Mục đích sử dụng |
| :--- | :--- |
| `npm run docs:add -- --id <id> --dir <vault_rel_dir> --title "..." --tag "..." --sort <chapter\|numeric\|alpha>` | Đăng ký thêm thư mục tài liệu có sẵn trong Obsidian Vault vào `sources.config.json`. |
| `npm run docs:link -- --target <abs_dir> --name <slug> --title "..."` | Tạo Windows NTFS Junction (`mklink /J`) vào `00_Knowledge_Web/<slug>` cho thư mục nằm ngoài Vault. |
| `npm run docs:remove -- --id <id>` | Gỡ một collection khỏi `sources.config.json` (lần `docs:sync` tiếp theo sẽ tự xóa bản ghi tương ứng trên DB). |
| `npm run docs:validate` | Biên dịch giả lập trong bộ nhớ, kiểm định Zod schema, broken links, broken fences và SVG `viewBox <= 420`. |
| `npm run docs:audit` | Thống kê số bài viết, số sơ đồ ASCII chờ chuyển SVG (`asciiPending`) và số code fence lỗi (`brokenFences`) theo từng collection. |
| `npm run docs:sync` | **Delta Sync:** Chỉ biên dịch và đẩy các bài thêm/sửa hoặc xóa bài đã gỡ (thêm `--local` để đồng bộ vào `.local/techdocs.db`). |
| `npm run docs:sync -- --full` | Tái tạo 100% toàn bộ `collections`, `docs` và chỉ mục FTS5 `docs_fts` từ Obsidian Vault. |

---

## 5. Lệnh Kiểm thử & Kiểm định (Verification)

```bash
npm run typecheck   # Kiểm tra TypeScript strict (tsc --noEmit) và Astro check
npm run lint        # Kiểm tra quy chuẩn format/lint bằng Biome
npm run test        # Chạy toàn bộ unit & integration tests với Vitest
npm run build       # Build gói Astro SSR (@astrojs/vercel) cho Production
```

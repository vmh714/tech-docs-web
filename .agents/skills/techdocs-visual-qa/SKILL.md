---
name: techdocs-visual-qa
description: >-
  Live browser Visual and DOM QA for tech_docs_web using the chrome_devtools MCP server
  across Desktop (1440x900) and Mobile (360x800) viewports and Anti-Halation themes. Use
  whenever verifying UI changes, layout regressions, sticky sidebars, tables, SVGs, or
  interactive modals/drawers.
---

# TechDocs Visual & DOM QA (`chrome_devtools` MCP)

Verify the live rendered app on **both Desktop and Mobile** using `chrome_devtools` MCP tools. Never rely on static CSS reading alone.

## Environment Prerequisites (Windows Sandbox Pitfall)

- `chrome_devtools` runs outside the sandbox. The Astro dev server **must** be started with `BypassSandbox: true` (`IsDaemon: true`) using the local SQLite database:
  ```powershell
  Set-Location "c:\Users\vuman\Documents\Obsidian Vault\60_Apps_Tools\tech_docs_web"
  $env:TURSO_DATABASE_URL="file:./.local/techdocs.db"
  $env:TURSO_AUTH_TOKEN=""
  npx astro dev --host 127.0.0.1 --port 4321
  ```
- **Critical Viewport Rule:** Never use `resize_page` for `360px` mobile — Chrome enforces a minimum window width (~500px). Always use `emulate`:
  - **Desktop:** `emulate` with `viewport: "1440x900x1"`
  - **Mobile:** `emulate` with `viewport: "360x800x2,mobile,touch"`

## Route & Viewport Matrix (Minimum Coverage)

1. **Long-TOC article** (auto-selected from `.local/techdocs.db` by longest `toc_json`, e.g. Rust Part 5 Collections): catches floating inner scrollbars, cramped wrapped TOC headings, and unbalanced right-column whitespace.
2. **Table-heavy article** (auto-selected by highest `.table-wrap` count): verifies multi-column wrapping and horizontal scrolling without crushing text.
3. **Code + KaTeX / SVG article** (auto-selected by `.katex` + `.code-block` or SVG richness): verifies code blocks, display equations, and diagram paint order.
4. Home `/` and Collection index `/<collection>/` when changing hub/navigation layouts.

Check across **4 mandatory viewports**:
- **Wide Desktop:** `1920x1080x1` (catches `max-width: 1400px` floating inner columns/scrollbars!)
- **Standard Desktop:** `1440x900x1`
- **Tablet / Split-screen:** `960x800x1` (catches `821–1080px` navigation dead zones!)
- **Mobile:** `360x800x2,mobile,touch`

## Visual Smell Criteria (Beyond Zero Overflow)

- **Nested Scrollbars:** Flag any inner `overflow-y: auto|scroll` panel (`.toc-right`, `.sidebar-left`) whose right edge floats mid-screen (`distFromRightEdge > 80px`) with thick native OS scrollbars (`scrollbarWidth >= 10px`).
- **Wrapped Nav Density:** Flag TOC/sidebar items wrapping to `>= 3` lines excessively.
- **Dead Space & Alignment:** Inspect `layoutBalance` gaps (`leftGap`, `rightGap`, `tocRightDistFromRight`).
- **Table & Formula Ergonomics:** Check `.table-wrap` column squeezing on `360px` and `1440px`, `.code-block` / `.katex-display` horizontal overflow.

## Execution Modes

### Mode 1 — Interactive `chrome_devtools` MCP (Preferred for Live Debugging)
- Requires `chrome_devtools` MCP server mounted in the session and Chrome remote debugging enabled (`chrome://inspect/#remote-debugging`) with the connection prompt allowed.
- Use `new_page`, `emulate`, `evaluate_script` (`sourcePath` -> `scripts/dom_probe.js`), `take_screenshot`, `list_console_messages`, `list_network_requests`, and `close_page`.

### Mode 2 — Zero-Dependency Local CDP Runner (Automated Batch & Fallback)
- Runs headless Chrome/Edge directly via Node.js v22 built-in `WebSocket` + `scripts/dom_probe.js` (zero extra npm dependencies). Use when `chrome_devtools` MCP is unavailable or for repeatable multi-viewport batch audits:
  ```powershell
  node "c:\Users\vuman\Documents\Obsidian Vault\60_Apps_Tools\tech_docs_web\.agents\skills\techdocs-visual-qa\scripts\cdp_audit.mjs" `
    --base-url "http://127.0.0.1:4321" `
    --out-dir "<artifact_dir>" `
    --json-out "<artifact_dir>\scratch\visual_qa_results.json"
  ```
  *(Run with `BypassSandbox: true` on Windows so local Chrome can reach `127.0.0.1:4321`.)*

## Audit Sequence

1. Open tab via `new_page` to `http://127.0.0.1:4321/`. Remember the returned `pageId`.
2. For each `(Route x Viewport x Theme)`:
   - Set viewport with `emulate`.
   - Navigate with `navigate_page` (`url`), wait for stability (`wait_for` if needed).
   - Set theme if needed (click theme button or `evaluate_script`).
   - Run DOM probe using `evaluate_script` with `sourcePath` pointing to:
     `c:\Users\vuman\Documents\Obsidian Vault\60_Apps_Tools\tech_docs_web\.agents\skills\techdocs-visual-qa\scripts\dom_probe.js`
     (with `format: "function"`).
   - Save screenshot with `take_screenshot` (`filePath` inside the conversation artifact directory, e.g. `ui_review_desktop_home_paper.png`, `ui_review_mobile_article_charcoal.png`).
3. **Interactive Checks (`take_snapshot` + `click` / `fill` / `press_key`):**
   - Theme switcher toggles `data-theme` and visually updates background/foreground colors.
   - Search modal opens, accepts input, renders results or empty state, and closes on `Escape`.
   - On Mobile `360x800`: open and close both Sidebar drawer and TOC drawer from `.mobile-bottom-bar`; take a screenshot of at least one open drawer to verify z-index, backdrop, and readability.
4. **Runtime Health Checks:**
   - Call `list_console_messages` (capture all errors and warnings).
   - Call `list_network_requests` (flag any request with status `>= 400`).
5. **Mandatory Visual Inspection:**
   - Read every saved screenshot with `read_file` to judge visual balance, spacing, contrast, Vietnamese line wrapping, SVG crispness/colors, overlapping controls, and clipped text. Metrics alone cannot catch aesthetic bugs.
6. **Cleanup:**
   - Close test tab via `close_page` (leave daemon cleanup to orchestrator if shared).

## Output Format (`UI_VERDICT`)

```markdown
### UI_VERDICT: PASS | FAIL

#### Coverage Matrix
| Route | Viewport | Theme | HTTP / Console | Overflow (px) | SVG Issues | Sticky OK | Screenshot |
| :--- | :--- | :--- | :---: | :---: | :---: | :---: | :--- |

#### Interactive Checks
- Theme switcher: PASS/FAIL (evidence)
- Search modal: PASS/FAIL (evidence)
- Mobile drawers (360px): PASS/FAIL (evidence)

#### Console & Network Errors
- Exact counts and representative messages (or `None`).

#### Findings
| ID | Severity | Route + Viewport + Theme | Selector / Area | Measured Evidence | Screenshot | Fix Required |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
```

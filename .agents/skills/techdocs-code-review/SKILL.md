---
name: techdocs-code-review
description: >-
  Read-only Two-Stage Code and Spec Review checklist tailored for tech_docs_web (Astro SSR,
  Turso libSQL, TypeScript strict, CSS Design Tokens, Mobile-First SVG). Use when auditing
  UI components, CSS layouts, compiler code, API routes, or diffs before merge.
---

# TechDocs Code & Spec Review

Perform a **read-only** review. Never edit files, stage changes, move `HEAD`, or spawn subagents. Ground every finding in an actual `file:line` reference read in this session.

## Stage 1 — Spec & Hard Guardrails (`AGENTS.md`)

Check every item relevant to the reviewed scope:

1. **No Regex Markdown/HTML Parsers:** All Markdown/HTML parsing must use AST pipelines (`unified` / `remark` / `rehype`). Flag any new regex parser (existing tracked debt in `compileHtmlSource()` is noted separately, not duplicated).
2. **No `<iframe>` for Standard Articles:** `mode: "article"` must render directly into the Astro DOM.
3. **Vercel Serverless Packaging Safety:** Never read `db/schema.sql` with `fs.readFileSync` at runtime (causes `ENOENT` in `/var/task`). Schema DDL must stay synchronized in `SCHEMA_SQL` (`db/schema.ts`).
4. **One-Way Sync & API Security:** Write endpoints (`POST /api/sync/batch`) must enforce timing-safe `Bearer SYNC_API_KEY` verification and Zod payload validation. Never mutate Obsidian Vault source files.
5. **CSS Sticky & Overflow Contract (`src/styles/`):**
   - `html`, `body`, `.layout-shell` MUST use `overflow-x: clip` (never `overflow-x: hidden`, which breaks `position: sticky` on Desktop sidebars/TOC).
   - Mobile (`<= 820px`) TOC navigation belongs only in `.mobile-bottom-bar` (no duplicate `#btn-topbar-toc` in `Topbar.astro`).
   - Multi-column tables inside `.table-wrap` must avoid mid-word Vietnamese wrapping (`overflow-wrap: normal; word-break: normal` on `th, td`) and enforce horizontal scroll inside `.table-wrap` without overflowing the page.
   - Inline SVGs in `diagrams/` must use CSS variables (`--svg-*`) instead of hardcoded hex colors, unique `<marker id="...">` prefixes, and mobile-first vertical `viewBox` width `<= 420`.
6. **Code Style:** Allman brace style (`{` on a new line) in new/modified TS/JS/CSS blocks; naming conventions (`snake_case` collection IDs, `camelCase` TS functions/vars, `PascalCase` types/components, `kebab-case` CSS tokens/classes).
7. **Git Hygiene:** No `.local/`, `*.db`, or compiled HTML committed to Git.

## Stage 2 — UI Architecture, Accessibility & Edge Cases

1. **Responsive Breakpoints Consistency:** Verify alignment across `reader.css`, `mobile.css`, and Astro components (`820px`, tablet/laptop widths where right TOC or left sidebar collapses). Flag conflicting media queries or dead CSS selectors.
2. **4-Theme Token Coverage:** Check `tokens.css` and component styles across `paper`, `light`, `charcoal`, and `navy`. Flag hardcoded light/dark colors (`#fff`, `#000`, `rgba(...)` backgrounds/borders) that lose contrast or clash on alternate themes.
3. **Interactive State & A11y:**
   - `SearchModal`: keyboard shortcut (`Ctrl/Cmd+K`), `Escape` close, backdrop click close, focus handling, debouncing/race conditions on fetch.
   - Mobile drawers (sidebar & TOC): scroll lock, backdrop dismissal, z-index layering relative to `.topbar` and `.mobile-bottom-bar`, safe-area padding (`env(safe-area-inset-bottom)`).
   - Theme switcher: persistence (`localStorage`), FOUC prevention inline script, active state indicator.
4. **Layout & Visual Stability:**
   - Long inline code, URLs, headings, and `.doc-missing-badge` wrapping on `360px` (`overflow-wrap: anywhere`, `min-width: 0` on flex/grid children).
   - Sticky element `top` offsets match actual `Topbar` height (`scroll-margin-top` on headings so anchor jumps are not covered).
   - Clean empty/error/404 states.

## Output Format (`REVIEW_VERDICT`)

Emit strictly:
```markdown
### REVIEW_VERDICT: APPROVE | REQUEST_CHANGES

#### Strengths
- Specific verified strengths with `file:line`.

#### Findings
| ID | Severity | File:Line | Guardrail / Spec | Evidence & Fix Required |
| :--- | :--- | :--- | :--- | :--- |
| CR-01 | BLOCKER/MAJOR/MINOR | `src/...:42` | Stage 1/2 rule | Exact issue, why it matters, concrete fix |

#### Declined to Judge
- One line per skipped/out-of-scope item with reason (or `None`).

#### Assessment
1-2 sentence technical conclusion.
```

import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  loadDiagramSvg,
  resolveAsciiDiagramId,
  validateSvgViewBox,
} from '../compiler/diagrams.js';
import {
  buildDocLookupMap,
  compileHtmlSource,
  compileMarkdown,
} from '../compiler/markdown.js';
import { normalizeMarkdown } from '../compiler/normalizer.js';
import type { CollectionPayload, DocPayload, SourcesConfig } from '../compiler/schemas.js';
import { compileAllFromVault, syncToLocalDb } from '../compiler/sync.js';
import { validateCompiledBatch } from '../compiler/validator.js';
import { createDbClient } from '../db/client.js';
import { getAllHashes, getDocBySlug, searchDocs } from '../db/repository.js';

const TEST_RUN_ID = `${Date.now()}`;
const TEMP_DB_NAME = `test-compiler-${TEST_RUN_ID}.db`;
const TEMP_DB_URL = `file:./.local/${TEMP_DB_NAME}`;
const TEMP_VAULT_DIR = resolve(process.cwd(), '.local', `test-compiler-vault-${TEST_RUN_ID}`);

const REAL_RUST_02_EXCERPT = `---
tags:
  - rust
  - ownership
  - borrowing
aliases:
  - Phần 2 - Ownership & Borrowing
---

# PHẦN 2: TRÁI TIM CỦA RUST — OWNERSHIP, BORROWING & SLICES (CHƯƠNG 4)

> [!INFO] Liên kết Lộ trình
> Trước: [[01_Core_Syntax_Cargo_Memory_Model]] | Tiếp theo: [[99_Missing_Target]]

---

## 2. Ba Quy tắc Ownership & Move Semantics

Xét \`String\` (cấu trúc gồm 3 word trên Stack: \`ptr\`, \`len\`, \`capacity\`; buffer thực tế nằm trên Heap):

\`\`\`text
Stack Frame (s1)                    Heap
┌───────────────────┐               ┌───┬───┬───┬───┬───┐
│ ptr  ─────────────┼──────────────►│ R │ u │ s │ t │   │
│ len: 4            │               └───┴───┴───┴───┴───┘
│ cap: 5            │
└───────────────────┘
\`\`\`

Chi phí $O(1)$ và căn bậc hai $\\sqrt{x}$ trong KaTeX vẫn hợp lệ.

\`\`\`rust
fn ownership_transfer()
{
    let s1 = String::from("STM32F4");
    let s2 = s1;
    println!("{}", s2);
}
\`\`\`

> [!IMPORTANT] Ý nghĩa Hệ thống của Aliasing XOR Mutability
> Quy tắc này loại bỏ đồng thời Data Race khi có $\\ge 2$ luồng.

## 4. Slice Types

\`\`\`text
Slice &[u8] trên Stack (16 bytes trên 64-bit, 8 bytes trên 32-bit MCU)
┌──────────────────┐         Buffer liên tục (Stack, Heap, hoặc .rodata Flash)
│ ptr  ────────────┼────────► ┌────┬────┬────┬────┬────┬────┐
│ len: 4           │          │ 02 │ A1 │ FF │ 0D │ .. │ .. │
└──────────────────┘          └────┴────┴────┴────┴────┴────┘
\`\`\`

\`\`\`text
src/
├── main.rs
└── lib.rs
\`\`\`

\`\`\`console
$ cargo test
running 2 tests
test result: ok.
\`\`\`

Xem lại [[01_Core_Syntax_Cargo_Memory_Model|Chương 01]] hoặc [[Non_Existent_Page]].

<script>window.__xss = true;</script>
`;

afterAll(() =>
{
  const localDir = resolve(process.cwd(), '.local');
  if (existsSync(localDir))
  {
    for (const entry of readdirSync(localDir))
    {
      if (entry.startsWith(`test-compiler-${TEST_RUN_ID}`))
      {
        try
        {
          unlinkSync(resolve(localDir, entry));
        }
        catch
        {
          // Ignore cleanup errors
        }
      }
    }
  }

  if (existsSync(TEMP_VAULT_DIR))
  {
    rmSync(TEMP_VAULT_DIR, { recursive: true, force: true });
  }
});

describe('SVG Registry & Diagram Validation (diagrams.ts)', () =>
{
  it('enforces Mobile-First viewBox width <= 420 and loads curated Rust SVGs', () =>
  {
    expect(validateSvgViewBox('<svg viewBox="0 0 400 412"></svg>')).toEqual({ ok: true, width: 400 });
    expect(validateSvgViewBox('<svg viewBox="0 0 420 200"></svg>')).toEqual({ ok: true, width: 420 });

    const tooWide = validateSvgViewBox('<svg viewBox="0 0 560 300"></svg>');
    expect(tooWide.ok).toBe(false);
    expect(tooWide.width).toBe(560);

    expect(validateSvgViewBox('<svg width="300"></svg>').ok).toBe(false);
    expect(validateSvgViewBox('<div>not svg</div>').ok).toBe(false);

    const svg1 = loadDiagramSvg('rust', 'string-stack-heap-move');
    const svg2 = loadDiagramSvg('rust', 'slice-fat-pointer-buffer');
    expect(svg1).not.toBeNull();
    expect(svg1).toContain('viewBox="0 0 400 412"');
    expect(svg2).not.toBeNull();
    expect(svg2).toContain('viewBox="0 0 400 318"');
    expect(loadDiagramSvg('rust', 'does-not-exist')).toBeNull();
  });

  it('resolves Rust ASCII diagrams to curated diagram IDs via map.json', () =>
  {
    const ascii1 = `Stack Frame (s1)                    Heap
┌───────────────────┐               ┌───┬───┬───┬───┬───┐
│ ptr  ─────────────┼──────────────►│ R │ u │ s │ t │   │
│ len: 4            │               └───┴───┴───┴───┴───┘
│ cap: 5            │
└───────────────────┘`;

    const ascii2 = `Slice &[u8] trên Stack (16 bytes trên 64-bit, 8 bytes trên 32-bit MCU)
┌──────────────────┐         Buffer liên tục (Stack, Heap, hoặc .rodata Flash)
│ ptr  ────────────┼────────► ┌────┬────┬────┬────┬────┬────┐
│ len: 4           │          │ 02 │ A1 │ FF │ 0D │ .. │ .. │
└──────────────────┘          └────┴────┴────┴────┴────┴────┘`;

    expect(resolveAsciiDiagramId('rust', ascii1)).toBe('string-stack-heap-move');
    expect(resolveAsciiDiagramId('rust', ascii2)).toBe('slice-fat-pointer-buffer');
    expect(resolveAsciiDiagramId('rust', '┌──┐\n│hi│\n└──┘')).toBeNull();
  });

  it('loads and validates every SVG in diagrams/rust/ with viewBox width <= 420 and unique marker IDs', () =>
  {
    const rustDiagramsDir = resolve(process.cwd(), 'diagrams', 'rust');
    const svgFiles = readdirSync(rustDiagramsDir).filter((file) => file.endsWith('.svg'));
    expect(svgFiles.length).toBeGreaterThanOrEqual(17);

    const seenMarkerIds = new Set<string>();
    for (const file of svgFiles)
    {
      const diagramId = file.replace(/\.svg$/, '');
      const svg = loadDiagramSvg('rust', diagramId);
      expect(svg, `Expected ${file} to load cleanly`).not.toBeNull();
      expect(validateSvgViewBox(svg ?? '').ok).toBe(true);
      expect(svg).toContain('role="img"');

      const markerMatches = [...(svg ?? '').matchAll(/<marker\b[^>]*\bid="([^"]+)"/g)];
      for (const match of markerMatches)
      {
        const markerId = match[1];
        expect(seenMarkerIds.has(markerId), `Duplicate marker id "${markerId}" in ${file}`).toBe(false);
        seenMarkerIds.add(markerId);
      }
    }

    expect(
      resolveAsciiDiagramId(
        'rust',
        'Stack Frame (s1) Heap Buffer\n│ ptr │ o │ r │ d │ e │ r │\n│ len: 5 │\n│ cap: 5 │'
      )
    ).toBe('string-stack-heap-move');
    expect(
      resolveAsciiDiagramId(
        'rust',
        'Slice &[u8] trên Stack\n│ ptr │ 47 │ 45 │ 54 │ 20 │ .. │ .. │\n│ len: 4 │'
      )
    ).toBe('slice-fat-pointer-buffer');
    expect(
      resolveAsciiDiagramId(
        'rust',
        '&T (Shared / Immutable) &mut T (Exclusive / Mutable)\n│ r1 │ mut_r │\n[ Vùng nhớ T ]'
      )
    ).toBe('borrowing-shared-vs-exclusive');
    expect(
      resolveAsciiDiagramId(
        'rust',
        'struct Sample { a: u8, b: u32, c: u8 }\n#[repr(C)] -> 12 bytes #[repr(Rust)] -> 8 bytes (reordered)\n│ a │ 3B padding │'
      )
    ).toBe('struct-repr-c-vs-rust-layout');
    expect(
      resolveAsciiDiagramId(
        'rust',
        'Stack (Vec<T>, 24 bytes)\n│ ptr: NonNull<T> │\n│ cap: usize (e.g., 5) │\n│ len: usize (e.g., 3) │'
      )
    ).toBe('vec-stack-heap-layout');
    expect(
      resolveAsciiDiagramId(
        'rust',
        'Fat Pointer trên Stack (&dyn Handler / Box<dyn Handler>)\n│ data_ptr │ Concrete Handler State (Heap)\n│ vtable_ptr │'
      )
    ).toBe('dyn-handler-fat-pointer');
    expect(
      resolveAsciiDiagramId(
        'rust',
        '*y ──► *(Deref::deref(&y))\n*y = val ──► *(DerefMut::deref_mut(&mut y)) = val'
      )
    ).toBe('deref-derefmut-coercion');
    expect(
      resolveAsciiDiagramId(
        'rust',
        'Inbound Adapters (RPC / HTTP / CLI)\napp/ (Use Cases & Ports)\ndomain/ (Pure Rust Core: Zero IO)\nOutbound Adapters (DB / Cap\'nP RPC / Mocks)'
      )
    ).toBe('hexagonal-architecture-rust');
    expect(
      resolveAsciiDiagramId(
        'rust',
        '[Cap\'n Proto Inbound] -> [Root Span: inbound_rpc]\n[app::CreateOrder] -> [C++ Payment Service]'
      )
    ).toBe('tracing-correlation-propagation');
    expect(
      resolveAsciiDiagramId(
        'rust',
        'Truyền thống (2 RTT): Promise Pipelining (1 RTT):\nopenSession() SessionCap.getBalance()'
      )
    ).toBe('capnp-promise-pipelining-rtt');
    expect(
      resolveAsciiDiagramId(
        'rust',
        '[Tokio Multi-Thread Workers (Send + Sync)] [Dedicated LocalSet Thread (!Send)]\nCapnpPaymentAdapter (Send + Sync)\nCached payment_service::Client'
      )
    ).toBe('capnp-tokio-localset-bridge');
  });
});

describe('AST Markdown & HTML Compiler (markdown.ts)', () =>
{
  it('compiles golden 02_ownership_borrowing_slices.standardized.md with Shiki, KaTeX, Callouts, and Inline SVGs', async () =>
  {
    const goldenPath = resolve(
      process.cwd(),
      'specs/golden/02_ownership_borrowing_slices.standardized.md'
    );
    const goldenMd = readFileSync(goldenPath, 'utf-8');

    const compiled = await compileMarkdown(goldenMd, {
      collectionId: 'rust',
      filename: '02_Ownership_Borrowing_Slices.md',
    });

    expect(compiled.title).toBe('Ownership, Borrowing & Slices');
    expect(compiled.asciiPendingCount).toBe(0);
    expect(compiled.canonicalHtml).toContain('<div class="canonical-article"');
    expect(compiled.canonicalHtml).toContain('<div class="code-block">');
    expect(compiled.canonicalHtml).toContain('github-light');
    expect(compiled.canonicalHtml).toContain('github-dark');
    expect(compiled.canonicalHtml).toContain('data-copy');
    expect(compiled.canonicalHtml).toContain('class="katex"');
    expect(compiled.canonicalHtml).toContain('class="callout callout-important"');
    expect(compiled.canonicalHtml).toContain('class="callout-title"');
    expect(compiled.canonicalHtml).toContain('class="diagram-card"');
    expect(compiled.canonicalHtml).toContain('viewBox="0 0 400 412"');
    expect(compiled.canonicalHtml).toContain('viewBox="0 0 400 318"');
    expect(compiled.canonicalHtml).not.toMatch(/<!doctype|<html|<head|<body|<script|<iframe|<style/i);

    expect(compiled.headings.length).toBeGreaterThanOrEqual(8);
    expect(compiled.headings.every((h) => compiled.canonicalHtml.includes(`id="${h.id}"`))).toBe(true);
    expect(compiled.searchAscii).toContain('ban chat memory-safety');
  });

  it('auto-replaces Rust ASCII blocks, resolves wikilinks, strips scripts, and classifies trees/terminals', async () =>
  {
    const lookupMap = buildDocLookupMap([
      {
        collectionId: 'rust',
        slug: '01_core_syntax_cargo_memory_model',
        mode: 'article',
        filename: '01_Core_Syntax_Cargo_Memory_Model.md',
        sourceRelPath: '20_Languages_Dev/Rust/01_Core_Syntax_Cargo_Memory_Model.md',
      },
    ]);

    const normalized = normalizeMarkdown(REAL_RUST_02_EXCERPT, '02_Ownership_Borrowing_Slices.md');
    expect(normalized.strippedObsidianHeader).toBe(true);

    const compiled = await compileMarkdown(normalized.markdown, {
      collectionId: 'rust',
      filename: '02_Ownership_Borrowing_Slices.md',
      docLookupMap: lookupMap,
      normalizedTitle: normalized.title,
    });

    expect(compiled.asciiPendingCount).toBe(0);
    expect(compiled.canonicalHtml).toContain('viewBox="0 0 400 412"');
    expect(compiled.canonicalHtml).toContain('viewBox="0 0 400 318"');
    expect(compiled.canonicalHtml).toContain('<div class="file-tree"><pre>');
    expect(compiled.canonicalHtml).toContain('<div class="terminal-block"><div class="terminal-head">OUTPUT / SHELL</div><pre>');
    expect(compiled.canonicalHtml).toContain('href="/rust/01_core_syntax_cargo_memory_model/"');
    expect(compiled.canonicalHtml).toContain('<span class="doc-missing-badge">Non_Existent_Page</span>');
    expect(compiled.canonicalHtml).not.toMatch(/<script/i);
    expect(compiled.canonicalHtml).not.toContain('window.__xss');
  });

  it('compiles standalone vs article HTML sources via compileHtmlSource', () =>
  {
    const standalone = compileHtmlSource(
      '<!DOCTYPE html><html><head><title>DMA Demo</title></head><body><h1>DMA Ring</h1><script>console.log(1)</script></body></html>',
      'dma_demo.html',
      'Embedded'
    );
    expect(standalone.mode).toBe('standalone');
    expect(standalone.title).toBe('DMA Ring');
    expect(standalone.canonicalHtml).toContain('<script>console.log(1)</script>');

    const article = compileHtmlSource(
      '<!DOCTYPE html><html><head><title>UART</title><style>body{}</style></head><body><h1>Giao thức UART</h1><h2 id="khung">Khung truyền</h2><p>Dữ liệu nối tiếp</p></body></html>',
      'uart.html',
      'Embedded'
    );
    expect(article.mode).toBe('article');
    expect(article.title).toBe('Giao thức UART');
    expect(article.canonicalHtml).toContain('<div class="canonical-article"');
    expect(article.canonicalHtml).not.toMatch(/<!doctype|<html|<head|<body|<style|<script/i);
    expect(article.headings).toEqual([{ level: 2, id: 'khung', text: 'Khung truyền' }]);
    expect(article.searchAscii).toContain('du lieu noi tiep');
  });

  it('wraps Markdown tables in .table-wrap and renders mermaid blocks cleanly', async () =>
  {
    const md = [
      '# System Primitives & Flows',
      '',
      '## 1. Comparison Table',
      '',
      '| Syscall | Description |',
      '| :--- | :--- |',
      '| `fork()` | Creates child process |',
      '| `execve()` | Replaces process image |',
      '',
      '## 2. Architecture Flow',
      '',
      '```mermaid',
      'flowchart TD',
      '  A["User Space"] --> B["Kernel Space"]',
      '  B --> C{"errno < 0?"}',
      '```',
    ].join('\n');

    const compiled = await compileMarkdown(md, {
      collectionId: 'tlpi',
      filename: 'ch02_fundamental_concepts.md',
    });

    expect(compiled.asciiPendingCount).toBe(0);
    expect(compiled.canonicalHtml).toMatch(/<div class="table-wrap">\s*<table>[\s\S]*<\/table>\s*<\/div>/);
    expect(compiled.canonicalHtml).toContain(
      '<figure class="diagram-card mermaid-card"><div class="mermaid-stage"><pre class="mermaid">flowchart TD\n  A[&quot;User Space&quot;] --&gt; B[&quot;Kernel Space&quot;]\n  B --&gt; C{&quot;errno &lt; 0?&quot;}</pre></div></figure>'
    );
    expect(compiled.canonicalHtml).not.toContain('shiki');

    const report = validateCompiledBatch(
      [
        {
          id: 'tlpi',
          title: 'TLPI',
          icon: '🐧',
          tag: 'TLPI',
          description: 'TLPI docs',
          category: 'Books',
          subcategory: 'OS',
          sortOrder: 0,
          configHash: 'tlpi-hash',
        },
      ],
      [
        {
          id: 'tlpi/ch02_fundamental_concepts',
          collectionId: 'tlpi',
          slug: 'ch02_fundamental_concepts',
          docOrder: 0,
          chapterLabel: '02',
          title: compiled.title,
          tag: 'TLPI',
          mode: 'article',
          canonicalHtml: compiled.canonicalHtml,
          headings: compiled.headings,
          plainText: compiled.plainText,
          searchAscii: compiled.searchAscii,
          sourceRelPath: 'ch02_fundamental_concepts.md',
          contentHash: 'doc-hash-mermaid-table',
          asciiPendingCount: compiled.asciiPendingCount,
          brokenFenceCount: 0,
          prevSlug: null,
          nextSlug: null,
        },
      ]
    );

    expect(report.ok).toBe(true);
    expect(report.errors).toEqual([]);
  });

  it('emits content-balanced <colgroup> column widths summing to 100% regardless of long headers', async () =>
  {
    const md = [
      '# Table Column Sizing',
      '',
      '| Very Long Descriptive Configuration Parameter Header Name | Value | Detailed Runtime Behavior & Memory Impact Description |',
      '| :--- | :--- | :--- |',
      '| `DMA_EN` | `1` | Enables high-speed DMA burst transfers whenever the peripheral FIFO threshold reaches half capacity across active channels. |',
      '| `IRQ_EN` | `0` | Disables asynchronous interrupt completion signaling so polling loops can drain buffered descriptors deterministically. |',
    ].join('\n');

    const compiled = await compileMarkdown(md, {
      collectionId: 'stm32',
      filename: 'table_sizing.md',
    });

    expect(compiled.canonicalHtml).toMatch(/<div class="table-wrap">\s*<table><colgroup>/);

    const colMatches = [...compiled.canonicalHtml.matchAll(/<col style="width:\s*([0-9.]+)%">/g)];
    expect(colMatches).toHaveLength(3);

    const widths = colMatches.map((m) => Number.parseFloat(m[1]));
    const totalWidth = widths.reduce((sum, w) => sum + w, 0);
    expect(totalWidth).toBeCloseTo(100, 5);

    // Short-content columns stay narrower than the long-description column even with a long header
    expect(widths[0]).toBeLessThan(widths[2]);
    expect(widths[1]).toBeLessThan(widths[2]);

    const twoColMd = [
      '# Two Column Sizing',
      '',
      '| Very Long Configuration Register Field Identifier Name | Notes |',
      '| :--- | :--- |',
      '| `CR1` | Controls primary peripheral enable bit, clock prescaler divider, and hardware flow-control synchronization across bus cycles. |',
      '| `SR2` | Reports active DMA overrun flags, busy bus detection state, and parity error counters for diagnostic telemetry handlers. |',
    ].join('\n');

    const compiledTwo = await compileMarkdown(twoColMd, {
      collectionId: 'stm32',
      filename: 'two_col_sizing.md',
    });

    const twoColMatches = [...compiledTwo.canonicalHtml.matchAll(/<col style="width:\s*([0-9.]+)%">/g)];
    expect(twoColMatches).toHaveLength(2);

    const twoWidths = twoColMatches.map((m) => Number.parseFloat(m[1]));
    expect(twoWidths[0] + twoWidths[1]).toBeCloseTo(100, 5);
    expect(twoWidths[0]).toBeLessThan(twoWidths[1]);
  });
});

describe('Contract Validator (validator.ts)', () =>
{
  function makeValidCollection(id = 'rust'): CollectionPayload
  {
    return {
      id,
      title: 'Rust Systems',
      icon: '🦀',
      tag: 'Rust',
      description: 'Rust docs',
      category: 'Programming Language Knowledge',
      subcategory: 'Rust',
      sortOrder: 0,
      configHash: 'col-hash-1',
    };
  }

  function makeValidDoc(overrides: Partial<DocPayload> = {}): DocPayload
  {
    return {
      id: 'rust/02_ownership',
      collectionId: 'rust',
      slug: '02_ownership',
      docOrder: 0,
      chapterLabel: '02',
      title: 'Ownership',
      tag: 'Rust',
      mode: 'article',
      canonicalHtml: '<div class="canonical-article"><h1>Ownership</h1></div>',
      headings: [],
      plainText: 'Ownership',
      searchAscii: 'ownership',
      sourceRelPath: '02_ownership.md',
      contentHash: 'doc-hash-1',
      asciiPendingCount: 0,
      brokenFenceCount: 0,
      prevSlug: null,
      nextSlug: null,
      ...overrides,
    };
  }

  it('rejects forbidden tags, leaked wikilinks, oversized SVGs, and broken internal links', () =>
  {
    const col = makeValidCollection();
    const badDocs: DocPayload[] = [
      makeValidDoc({
        id: 'rust/bad_script',
        slug: 'bad_script',
        canonicalHtml: '<div class="canonical-article"><h1>X</h1><script>alert(1)</script></div>',
      }),
      makeValidDoc({
        id: 'rust/bad_wiki',
        slug: 'bad_wiki',
        canonicalHtml: '<div class="canonical-article"><h1>X</h1><p>See [[Unresolved]]</p></div>',
      }),
      makeValidDoc({
        id: 'rust/bad_svg',
        slug: 'bad_svg',
        canonicalHtml: '<div class="canonical-article"><h1>X</h1><svg viewBox="0 0 600 200"></svg></div>',
      }),
      makeValidDoc({
        id: 'rust/bad_href',
        slug: 'bad_href',
        canonicalHtml: '<div class="canonical-article"><h1>X</h1><a href="/rust/missing_doc/">Go</a></div>',
      }),
    ];

    const report = validateCompiledBatch([col], badDocs);
    expect(report.ok).toBe(false);
    expect(report.errors.map((e) => e.code)).toEqual(
      expect.arrayContaining([
        'FORBIDDEN_HTML_TAG',
        'LEAKED_WIKILINK',
        'SVG_VIEWBOX_INVALID',
        'BROKEN_INTERNAL_LINK',
      ])
    );
  });

  it('allows KaTeX internal SVGs and reports broken fences as warning unless strict', () =>
  {
    const col = makeValidCollection();
    const doc = makeValidDoc({
      canonicalHtml:
        '<div class="canonical-article"><h1>Math</h1>' +
        '<span class="katex"><span class="katex-html"><svg viewBox="0 0 400000 1080"></svg></span></span>' +
        '<pre><code>[[kept_in_code]]</code></pre>' +
        '</div>',
      brokenFenceCount: 2,
    });

    const normalReport = validateCompiledBatch([col], [doc]);
    expect(normalReport.ok).toBe(true);
    expect(normalReport.warnings.length).toBe(1);
    expect(normalReport.warnings[0].code).toBe('BROKEN_FENCE');

    const strictReport = validateCompiledBatch([col], [doc], { strict: true });
    expect(strictReport.ok).toBe(false);
    expect(strictReport.errors[0].code).toBe('BROKEN_FENCE');
  });
});

describe('Vault Compile & Delta Sync Engine (sync.ts)', () =>
{
  it('compiles a multi-file fixture vault, passes validation, and performs delta sync + deletes on SQLite', async () =>
  {
    const rustDir = resolve(TEMP_VAULT_DIR, 'rust');
    const notesDir = resolve(TEMP_VAULT_DIR, '00_Knowledge_Web');
    mkdirSync(rustDir, { recursive: true });
    mkdirSync(notesDir, { recursive: true });

    writeFileSync(
      resolve(rustDir, '01_Core_Syntax_Cargo_Memory_Model.md'),
      '# Core Syntax & Cargo\n\n## 1. Cargo Basics\n\nKhởi tạo dự án Rust nhúng.\n',
      'utf-8'
    );
    writeFileSync(
      resolve(rustDir, '02_Ownership_Borrowing_Slices.md'),
      REAL_RUST_02_EXCERPT,
      'utf-8'
    );
    writeFileSync(
      resolve(rustDir, '03_Extra_Chapter.md'),
      '# Extra Chapter\n\nNội dung chương phụ để kiểm tra xóa delta.\n',
      'utf-8'
    );
    writeFileSync(
      resolve(notesDir, 'interactive_uart.html'),
      '<!DOCTYPE html><html><head><title>UART Visualizer</title></head><body><h1>UART Frame</h1><script>const x = 1;</script></body></html>',
      'utf-8'
    );

    const config: SourcesConfig = {
      vaultRoot: TEMP_VAULT_DIR,
      autoDiscover: {
        enabled: true,
        root: '00_Knowledge_Web',
        defaultCollectionId: 'knowledge_notes',
        title: 'Tri Thức Kỹ Thuật',
        icon: '🧠',
        tag: 'Tri Thức',
        description: 'Ghi chú kỹ thuật',
        sort: 'numeric',
      },
      collections: [
        {
          id: 'rust',
          title: 'Rust Systems Programming',
          icon: '🦀',
          tag: 'Rust',
          description: 'Rust nhúng và hệ thống',
          sourceDir: 'rust',
          sort: 'numeric',
          recursive: false,
          skipFiles: [],
          skipDirs: [],
        },
      ],
    };

    const compiled1 = await compileAllFromVault(config);
    expect(compiled1.validation.ok).toBe(true);
    expect(compiled1.collections.length).toBe(2);
    expect(compiled1.docs.length).toBe(4);

    const rust02 = compiled1.docs.find((d) => d.id === 'rust/02_ownership_borrowing_slices');
    expect(rust02).toBeDefined();
    expect(rust02?.asciiPendingCount).toBe(0);
    expect(rust02?.canonicalHtml).toContain('viewBox="0 0 400 412"');
    expect(rust02?.canonicalHtml).toContain('viewBox="0 0 400 318"');
    expect(rust02?.prevSlug).toBe('01_core_syntax_cargo_memory_model');
    expect(rust02?.nextSlug).toBe('03_extra_chapter');

    // 1. Initial sync to temp SQLite DB
    const sync1 = await syncToLocalDb(compiled1, { dbUrl: TEMP_DB_URL });
    expect(sync1.upserted).toBe(4);
    expect(sync1.deleted).toBe(0);
    expect(sync1.skipped).toBe(0);

    // 2. Second delta sync with no changes -> 0 upserts, all skipped
    const sync2 = await syncToLocalDb(compiled1, { dbUrl: TEMP_DB_URL });
    expect(sync2.upserted).toBe(0);
    expect(sync2.deleted).toBe(0);
    expect(sync2.skipped).toBe(4);
    expect(sync2.chunks).toBe(0);

    // 3. Edit 1 file & remove 1 file -> delta sync upserts affected docs and deletes removed doc
    writeFileSync(
      resolve(rustDir, '01_Core_Syntax_Cargo_Memory_Model.md'),
      '# Core Syntax & Cargo\n\n## 1. Cargo Updated\n\nCập nhật nội dung điều khiển ngoại vi.\n',
      'utf-8'
    );
    unlinkSync(resolve(rustDir, '03_Extra_Chapter.md'));

    const compiled2 = await compileAllFromVault(config);
    expect(compiled2.validation.ok).toBe(true);
    expect(compiled2.docs.length).toBe(3);

    const sync3 = await syncToLocalDb(compiled2, { dbUrl: TEMP_DB_URL });
    expect(sync3.deleted).toBe(1);
    expect(sync3.upserted).toBe(2); // 01 edited + 02 nextSlug changed from 03 -> null
    expect(sync3.skipped).toBe(1); // interactive_uart untouched

    // Verify DB state and Vietnamese FTS5 search
    const client = createDbClient(TEMP_DB_URL);
    try
    {
      const hashes = await getAllHashes(client);
      expect(hashes.docs['rust/03_extra_chapter']).toBeUndefined();

      const updatedDoc = await getDocBySlug(client, 'rust', '01_core_syntax_cargo_memory_model');
      expect(updatedDoc?.plainText).toContain('Cập nhật nội dung điều khiển ngoại vi');

      const searchRes = await searchDocs(client, { query: 'dieu khien ngoai vi' });
      expect(searchRes.map((r) => r.docId)).toContain('rust/01_core_syntax_cargo_memory_model');
    }
    finally
    {
      client.close();
    }
  });
});

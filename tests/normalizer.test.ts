import { describe, expect, it } from 'vitest';
import { normalizeMarkdown, normalizeTitle } from '../compiler/normalizer.js';

describe('normalizeTitle', () =>
{
  it('strips leading emojis and course prefixes while preserving mixed-case titles', () =>
  {
    expect(normalizeTitle('🦀 Khóa học C++: Lập trình hướng đối tượng (OOP)')).toBe(
      'Lập trình hướng đối tượng (OOP)'
    );
    expect(normalizeTitle('⚡ Khóa Học Lập Trình C++: Hàm Ảo Thuần Túy')).toBe(
      'Hàm Ảo Thuần Túy'
    );
    expect(normalizeTitle('🚀 BÀI GIẢNG 11: QUẢN LÝ BỘ NHỚ C++ VÀ RAII TRÊN STM32')).toBe(
      'Quản Lý Bộ Nhớ C++ Và RAII Trên STM32'
    );
  });

  it('converts ALL-CAPS titles to smart Title Case and preserves technical acronyms', () =>
  {
    expect(
      normalizeTitle('GIAO TIẾP UART, DMA, TCP/IP VÀ CHUẨN UTF-8 TRONG RTOS API')
    ).toBe('Giao Tiếp UART, DMA, TCP/IP Và Chuẩn UTF-8 Trong RTOS API');

    expect(
      normalizeTitle('C++ RAII, SFINAE, NLL VÀ CẤP PHÁT I/O TRÊN POSIX MCU')
    ).toBe('C++ RAII, SFINAE, NLL Và Cấp Phát I/O Trên POSIX MCU');
  });
});

describe('normalizeMarkdown', () =>
{
  it('strips Rust Obsidian YAML frontmatter, nav callout, and normalizes ALL-CAPS H1', () =>
  {
    const raw = [
      '---',
      'tags:',
      '  - rust',
      '  - ownership',
      '  - borrowing',
      'aliases:',
      '  - Phần 2 - Ownership & Borrowing',
      '---',
      '',
      '# PHẦN 2: TRÁI TIM CỦA RUST — OWNERSHIP, BORROWING & SLICES (C++ VS RUST API)',
      '',
      '> [!INFO] Liên kết Lộ trình',
      '> Trước: [[01_Core_Syntax_Cargo_Memory_Model]] | Mục lục: [[00_Rust_Master_Roadmap]] | Tiếp theo: [[03_Structs_Enums_Pattern_Matching]]',
      '',
      '---',
      '',
      '## 1. Bản chất Memory-Safety Không Cần Garbage Collector',
      '',
      'Nội dung chính về Rust và C++ API.',
    ].join('\r\n');

    const result = normalizeMarkdown(raw, '02_Ownership_Borrowing_Slices.md');

    expect(result.strippedObsidianHeader).toBe(true);
    expect(result.strippedPdfToc).toBe(false);
    expect(result.strippedDeadAnchors).toBe(0);
    expect(result.brokenFenceCount).toBe(0);
    expect(result.title).toBe(
      'Phần 2: Trái Tim Của Rust — Ownership, Borrowing & Slices (C++ Vs Rust API)'
    );
    expect(result.markdown).not.toContain('\r\n');
    expect(result.markdown).not.toContain('tags:');
    expect(result.markdown).not.toContain('aliases:');
    expect(result.markdown).not.toContain('[!INFO] Liên kết Lộ trình');
    expect(result.markdown).not.toContain('[[01_Core_Syntax_Cargo_Memory_Model]]');
    expect(result.markdown.startsWith(`# ${result.title}\n`)).toBe(true);
    expect(result.markdown).toContain('## 1. Bản chất Memory-Safety Không Cần Garbage Collector');
  });

  it('strips ELDD PDF-extracted print TOC table at top of file', () =>
  {
    const raw = [
      '# Chương 2: Khám phá bên trong Kernel (A Peek Inside the Kernel)',
      '',
      '| Trong Chương Này                           |    |',
      '|------------------------------------------|----|',
      '| Khởi Động (Booting Up)                   | 18 |',
      '| Chế độ Kernel và Chế độ User             | 30 |',
      '| Bộ định thời Kernel (Kernel Timers)      | 31 |',
      '| Xem xét Mã nguồn (Looking at the Sources) | 52 |',
      '',
      'Trước khi bắt đầu hành trình bước vào thế giới driver...',
      '',
      '## Khởi Động (Booting Up)',
    ].join('\n');

    const result = normalizeMarkdown(raw, 'ch02_a_peek_inside_the_kernel.md');

    expect(result.strippedPdfToc).toBe(true);
    expect(result.strippedObsidianHeader).toBe(false);
    expect(result.title).toBe('Chương 2: Khám phá bên trong Kernel (A Peek Inside the Kernel)');
    expect(result.markdown).not.toContain('| Trong Chương Này');
    expect(result.markdown).not.toContain('| Khởi Động (Booting Up)                   | 18 |');
    expect(result.markdown).toContain('Trước khi bắt đầu hành trình bước vào thế giới driver...');
    expect(result.markdown).toContain('## Khởi Động (Booting Up)');
  });

  it('replaces TLPI dead PDF page anchors with plain label text while keeping prose', () =>
  {
    const raw = [
      '# Chương 3: Khái niệm lập trình hệ thống (System Programming Concepts)',
      '',
      'Hàm bọc sẽ thiết lập biến toàn cục `errno` (xem Mục [3.4](#page-27-0)) bằng giá trị này.',
      '',
      '[Hình 3-1](#page-25-0) minh họa chuỗi sự kiện của system call `execve()`.',
    ].join('\n');

    const result = normalizeMarkdown(raw, 'ch03_system_programming_concepts.md');

    expect(result.strippedDeadAnchors).toBe(2);
    expect(result.markdown).toContain('xem Mục 3.4) bằng giá trị này.');
    expect(result.markdown).toContain('Hình 3-1 minh họa chuỗi sự kiện');
    expect(result.markdown).not.toContain('#page-27-0');
    expect(result.markdown).not.toContain('#page-25-0');
  });

  it('detects LDD3 broken include headings and unmatched odd fence lines', () =>
  {
    const raw = [
      '# Chương 2: Xây dựng và Chạy Module (Building and Running Modules)',
      '',
      'Đoạn mã sau đây là một module "hello world" hoàn chỉnh:',
      '',
      '## include <linux/init.h>',
      '',
      '## include <linux/module.h>',
      '',
      'MODULE_LICENSE("Dual BSD/GPL");',
      'static int hello_init(void)',
      '{',
      '    return 0;',
      '}',
      '',
      '```',
      '',
      'Bạn có thể kiểm tra module với các tiện ích:',
      '',
      '```',
      '% make',
      'CC [M] /home/ldd3/src/misc-modules/hello.o',
      '```',
    ].join('\n');

    const result = normalizeMarkdown(raw, 'ch02_building_and_running_modules.md');

    expect(result.brokenFenceCount).toBeGreaterThan(0);
    expect(result.brokenFenceCount).toBe(3);
  });

  it('falls back to filename when markdown has no H1 heading', () =>
  {
    const raw = '## 1. Tổng quan\n\nNội dung ghi chú không có H1.';
    const result = normalizeMarkdown(raw, 'stm32_dma_notes.md');

    expect(result.title).toBe('STM32 DMA Notes');
    expect(result.brokenFenceCount).toBe(0);
  });

  it('strips empty fenced blocks and stray prose fence openers without breaking subsequent code blocks', () =>
  {
    const raw = [
      '# Chương 2: Khái niệm cơ bản (Fundamental Concepts)',
      '',
      'Đoạn văn bản trước khối nhiễu PDF.',
      '',
      '```',
      '',
      '```',
      '',
      '```',
      '   ',
      '```',
      '',
      '```',
      '```',
      '',
      '``` [Lions, 1996] là một tài liệu kinh điển về mã nguồn UNIX.',
      '',
      '',
      '',
      'Đoạn văn sau các dòng trống thừa.',
      '',
      '```c',
      'int main(void)',
      '{',
      '    return 0;',
      '}',
      '```',
    ].join('\n');

    const result = normalizeMarkdown(raw, 'ch02_fundamental_concepts.md');

    expect(result.brokenFenceCount).toBe(0);
    expect(result.markdown).toContain('[Lions, 1996] là một tài liệu kinh điển về mã nguồn UNIX.');
    expect(result.markdown).not.toContain('``` [Lions, 1996]');
    expect(result.markdown).not.toMatch(/```\s*\n\s*```/);
    expect(result.markdown).not.toContain('\n\n\n');
    expect(result.markdown).toContain('```c\nint main(void)\n{\n    return 0;\n}\n```');
  });

  it('tracks blockquote/callout-prefixed code fences without inverting fence parity', () =>
  {
    const raw = [
      '# Callout Fence Parity',
      '',
      '> [!NOTE] Ví dụ C++',
      '> ```cpp',
      '> # Comment inside fence must not alter H1',
      '>',
      '>',
      '> int x = 42;',
      '> ```',
      '',
      'Văn bản sau callout.',
      '',
      '```rust',
      'fn main() {}',
      '```',
    ].join('\n');

    const result = normalizeMarkdown(raw, 'callout_fence.md');

    expect(result.brokenFenceCount).toBe(0);
    expect(result.title).toBe('Callout Fence Parity');
    expect(result.markdown).toContain('> ```cpp\n> # Comment inside fence must not alter H1\n>\n>\n> int x = 42;\n> ```');
    expect(result.markdown).toContain('```rust\nfn main() {}\n```');
  });

  it('strips generalized stray prose backtick openers while preserving valid fence tags and metadata', () =>
  {
    const raw = [
      '# Stray Prose Openers',
      '',
      '``` (Các bản phân phối Linux thường đi kèm trình biên dịch GCC.)',
      '',
      '```, bao gồm các hệ thống nhúng và máy chủ.',
      '',
      '``` [Lions, 1996] là tài liệu kinh điển về mã nguồn UNIX.',
      '',
      '```ts title="foo.ts"',
      'const value: number = 1;',
      '```',
      '',
      '```diagram id="foo"',
      'A -> B',
      '```',
    ].join('\n');

    const result = normalizeMarkdown(raw, 'stray_prose_openers.md');

    expect(result.brokenFenceCount).toBe(0);
    expect(result.markdown).toContain('(Các bản phân phối Linux thường đi kèm trình biên dịch GCC.)');
    expect(result.markdown).toContain(', bao gồm các hệ thống nhúng và máy chủ.');
    expect(result.markdown).toContain('[Lions, 1996] là tài liệu kinh điển về mã nguồn UNIX.');
    expect(result.markdown).not.toContain('``` (Các bản');
    expect(result.markdown).not.toContain('```, bao gồm');
    expect(result.markdown).not.toContain('``` [Lions, 1996]');
    expect(result.markdown).toContain('```ts title="foo.ts"\nconst value: number = 1;\n```');
    expect(result.markdown).toContain('```diagram id="foo"\nA -> B\n```');
  });

  it('repairs PDF-corrupted preprocessor headings inside fenced C blocks only', () =>
  {
    const raw = [
      '# Preprocessor Repair',
      '',
      '```c',
      '## include <stdio.h>',
      '## define FOO 1',
      '',
      'int main(void)',
      '{',
      '    return FOO;',
      '}',
      '```',
    ].join('\n');

    const result = normalizeMarkdown(raw, 'preprocessor_repair.md');

    expect(result.brokenFenceCount).toBe(0);
    expect(result.markdown).toContain('#include <stdio.h>');
    expect(result.markdown).toContain('#define FOO 1');
    expect(result.markdown).not.toContain('## include <stdio.h>');
    expect(result.markdown).not.toContain('## define FOO 1');
  });

  it('detects nested language-tagged opening fences inside an already-open fence', () =>
  {
    const raw = [
      '# Nested Fence Detection',
      '',
      '```c',
      'int a = 1;',
      '',
      '```cpp',
      'int b = 2;',
      '```',
    ].join('\n');

    const result = normalizeMarkdown(raw, 'nested_fence.md');

    expect(result.brokenFenceCount).toBeGreaterThanOrEqual(1);
  });

  it('allows valid 3-backtick code fences nested inside 4-backtick outer fences', () =>
  {
    const raw = [
      '# Valid Four-Backtick Fence',
      '',
      '````markdown',
      '```rust',
      'fn main()',
      '{',
      '    assert_eq!(2 + 2, 4);',
      '}',
      '```',
      '````',
    ].join('\n');

    const result = normalizeMarkdown(raw, 'four_backtick_fence.md');

    expect(result.brokenFenceCount).toBe(0);
    expect(result.markdown).toContain('````markdown\n```rust');
  });
});

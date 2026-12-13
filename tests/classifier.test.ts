import { describe, expect, it } from 'vitest';
import { classifyFencedBlock, SOURCE_CODE_LANGS } from '../compiler/classifier.js';

describe('classifyFencedBlock', () =>
{
  it('classifies recognized source-code languages including rust and cpp', () =>
  {
    expect(SOURCE_CODE_LANGS.has('rust')).toBe(true);
    expect(SOURCE_CODE_LANGS.has('cpp')).toBe(true);

    const rustBlock = classifyFencedBlock(
      'rust',
      [
        'fn main()',
        '{',
        '    let s = String::from("STM32F4");',
        '    println!("{}", s);',
        '}',
      ].join('\n')
    );
    expect(rustBlock).toEqual({ kind: 'source-code', lang: 'rust' });

    const cppBlock = classifyFencedBlock(
      'C++',
      [
        '#include <memory>',
        '// +---+ boxed comment should not override cpp',
        'std::unique_ptr<int> ptr = std::make_unique<int>(42);',
      ].join('\n')
    );
    expect(cppBlock).toEqual({ kind: 'source-code', lang: 'c++' });
  });

  it('classifies directory trees as file-tree', () =>
  {
    const treeContent = [
      'my_firmware/',
      '├── Cargo.toml',
      '├── build.rs',
      '└── src/',
      '    ├── main.rs',
      '    └── hal.rs',
    ].join('\n');

    expect(classifyFencedBlock('', treeContent)).toEqual({
      kind: 'file-tree',
      lang: '',
    });
    expect(classifyFencedBlock('text', treeContent)).toEqual({
      kind: 'file-tree',
      lang: 'text',
    });
    expect(classifyFencedBlock('tree', 'src/\n  main.rs')).toEqual({
      kind: 'file-tree',
      lang: 'tree',
    });
  });

  it('classifies shell sessions and kernel boot logs as terminal-block', () =>
  {
    const ldd3MakeSession = [
      '% make',
      'make[1]: Entering directory `/usr/src/linux-2.6.10`',
      '  CC [M]  /home/ldd3/src/misc-modules/hello.o',
      '  LD [M]  /home/ldd3/src/misc-modules/hello.ko',
      'root# insmod ./hello.ko',
    ].join('\n');

    expect(classifyFencedBlock('', ldd3MakeSession)).toEqual({
      kind: 'terminal-block',
      lang: '',
    });

    const kernelBootLog = [
      'Linux version 2.6.25 (gcc version 4.3.2)',
      'BIOS-e820: 0000000000000000 - 000000000009fc00 (usable)',
    ].join('\n');

    expect(classifyFencedBlock('txt', kernelBootLog)).toEqual({
      kind: 'terminal-block',
      lang: 'txt',
    });

    expect(classifyFencedBlock('console', '$ cargo build --release')).toEqual({
      kind: 'terminal-block',
      lang: 'console',
    });
  });

  it('classifies Stack/Heap Unicode and ASCII box diagrams as ascii-diagram', () =>
  {
    const unicodeStackHeap = [
      '┌──────────────────┐        ┌───────────────┐',
      '│ Stack (s1)       │        │ Heap Buffer   │',
      '├──────────────────┤        ├───────────────┤',
      '│ ptr  ────────────┼────────► "STM32F4"     │',
      '│ len = 7          │        │               │',
      '└──────────────────┘        └───────────────┘',
    ].join('\n');

    expect(classifyFencedBlock('', unicodeStackHeap)).toEqual({
      kind: 'ascii-diagram',
      lang: '',
    });

    const asciiFlow = [
      '+------------------+',
      '|     Power On     |',
      '+------------------+',
      '          |',
      '          v',
      '+------------------+',
      '|       BIOS       |',
      '+------------------+',
    ].join('\n');

    expect(classifyFencedBlock('text', asciiFlow)).toEqual({
      kind: 'ascii-diagram',
      lang: 'text',
    });
  });

  it('falls back to terminal-block for plain text and never highlights as source-code', () =>
  {
    const plainOutput = 'Kernel module loaded successfully.\nStatus: OK';
    expect(classifyFencedBlock('', plainOutput)).toEqual({
      kind: 'terminal-block',
      lang: '',
    });
    expect(classifyFencedBlock('text', plainOutput)).toEqual({
      kind: 'terminal-block',
      lang: 'text',
    });
  });

  it('classifies capnp IDL with arrows and markdown with <-> and tables as source-code', () =>
  {
    const capnpBlock = [
      '@0xa4f291c83e7b1042;',
      'interface OrderService {',
      '  createOrder @0 (req :CreateOrderRequest) -> (res :CreateOrderResponse);',
      '  openSession @1 () -> (session :SessionCap);',
      '}',
    ].join('\n');

    expect(classifyFencedBlock('capnp', capnpBlock)).toEqual({
      kind: 'source-code',
      lang: 'capnp',
    });

    const markdownBlock = [
      '# Rust <-> C++ Interop Guide',
      '',
      '| Layer | Role |',
      '| :--- | :--- |',
      '| `domain/` | Pure Rust core |',
      '| `adapters/` | Cap\'n Proto ACL |',
    ].join('\n');

    expect(classifyFencedBlock('markdown', markdownBlock)).toEqual({
      kind: 'source-code',
      lang: 'markdown',
    });
  });
});

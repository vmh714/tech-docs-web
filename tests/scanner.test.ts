import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { addCollection, linkExternalFolder, removeCollection } from '../compiler/lifecycle';
import {
  extractChapterLabel,
  loadSourcesConfig,
  scanVault,
  slugifyFileStem,
  sortScannedEntries,
  walkDirectorySafe,
} from '../compiler/scanner';
import { type SourcesConfig, SourcesConfigSchema, SyncBatchPayloadSchema } from '../compiler/schemas';

const tempRoots: string[] = [];

function createTempDir(prefix: string): string
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempRoots.push(dir);
  return dir;
}

function tryCreateDirLoop(linkPath: string, targetPath: string): boolean
{
  if (process.platform === 'win32')
  {
    try
    {
      execFileSync('cmd', ['/c', 'mklink', '/J', linkPath, targetPath], { stdio: 'pipe' });
      return true;
    }
    catch
    {
      // Fall back to symlink attempt below
    }
  }

  try
  {
    fs.symlinkSync(targetPath, linkPath, 'dir');
    return true;
  }
  catch (err)
  {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'EPERM' || code === 'EACCES')
    {
      return false;
    }
    throw err;
  }
}

describe('schemas & real sources.config.json validation', () =>
{
  it('validates real sources.config.json via SourcesConfigSchema and reflects category/subcategory in ScannedCollection', () =>
  {
    const configPath = path.resolve(process.cwd(), 'sources.config.json');
    const config = loadSourcesConfig(configPath);

    expect(config.autoDiscover.enabled).toBe(false);
    expect(config.autoDiscover.defaultCollectionId).toBe('knowledge_notes');
    expect(config.autoDiscover.category).toBe('Knowledge Notes');
    expect(config.autoDiscover.subcategory).toBe('');
    expect(config.collections.length).toBeGreaterThanOrEqual(6);
    expect(config.collections.find((c) => c.id === 'cpp')?.extraFiles?.[0]?.prepend).toBe(true);

    const scanned = scanVault(config);
    expect(
      scanned.collections.map((c) => ({
        id: c.id,
        category: c.category,
        subcategory: c.subcategory,
      }))
    ).toEqual([
      { id: 'cpp', category: 'Programming Language Knowledge', subcategory: 'C++' },
      { id: 'cpp_slide', category: 'Programming Language Knowledge', subcategory: 'C++' },
      { id: 'rust', category: 'Programming Language Knowledge', subcategory: 'Rust' },
      { id: 'tlpi', category: 'Books', subcategory: 'OS' },
      { id: 'eldd', category: 'Books', subcategory: 'OS' },
      { id: 'ldd3', category: 'Books', subcategory: 'OS' },
      { id: 'rust_basics', category: 'Programming Language Knowledge', subcategory: 'Rust' },
    ]);
  });

  it('rejects invalid collection IDs and invalid sync payloads', () =>
  {
    const badConfig =
    {
      vaultRoot: 'C:/Vault',
      autoDiscover:
      {
        enabled: true,
        root: '00_Knowledge_Web',
        defaultCollectionId: 'knowledge_notes',
        title: 'Notes',
        icon: '🧠',
        tag: 'Notes',
        description: 'Desc',
        sort: 'numeric',
      },
      collections:
      [
        {
          id: 'Invalid-ID!',
          title: 'Bad',
          icon: '❌',
          tag: 'Bad',
          description: 'Bad',
          sourceDir: 'bad',
          sort: 'numeric',
        },
      ],
    };

    expect(() => SourcesConfigSchema.parse(badConfig)).toThrow();

    const badBatch =
    {
      collections: [],
      upsertDocs: Array.from({ length: 51 }, () => (
      {
        id: 'c/d',
        collectionId: 'c',
        slug: 'd',
        docOrder: 0,
        chapterLabel: '00',
        title: 'T',
        tag: 'T',
        mode: 'article',
        canonicalHtml: '<div>hi</div>',
        headings: [],
        plainText: 'hi',
        searchAscii: 'hi',
        sourceRelPath: 'd.md',
        contentHash: 'abc',
        asciiPendingCount: 0,
        brokenFenceCount: 0,
        prevSlug: null,
        nextSlug: null,
      })),
      deleteDocIds: [],
      syncTimestamp: new Date().toISOString(),
    };

    expect(() => SyncBatchPayloadSchema.parse(badBatch)).toThrow();
  });
});

describe('slugifyFileStem, extractChapterLabel & sortScannedEntries', () =>
{
  it('slugifies filenames deterministically', () =>
  {
    expect(slugifyFileStem('02_Ownership_Borrowing_Slices.md')).toBe('02_ownership_borrowing_slices');
    expect(slugifyFileStem('13.1_C++_Data_structure,_Algorithm_in_C++_vi.md')).toBe(
      '13_1_c_data_structure_algorithm_in_c_vi'
    );
    expect(slugifyFileStem('Kiến trúc Hệ thống.html')).toBe('kien_truc_he_thong');
  });

  it('extracts chapter labels with fallback to zero-padded order', () =>
  {
    expect(extractChapterLabel('ch03_system_programming.md', 2)).toBe('Ch03');
    expect(extractChapterLabel('02_Ownership_Borrowing_Slices.md', 5)).toBe('02');
    expect(extractChapterLabel('1_C++_Variables.md', 0)).toBe('01');
    expect(extractChapterLabel('06b_library_fundamentals.md', 4)).toBe('06b');
    expect(extractChapterLabel('13.1_C++_Data.md', 4)).toBe('13.1');
    expect(extractChapterLabel('learn_summary.md', 0)).toBe('00');
  });

  it('sorts chapter, numeric, and alpha modes with prepend pinning', () =>
  {
    const sample =
    [
      { filename: '10_advanced.md' },
      { filename: '2_basics.md' },
      { filename: 'ch03_kernel.md' },
      { filename: 'ch01_intro.md' },
      { filename: '06b_extra.md' },
      { filename: '06_cmake.md' },
      { filename: '13.2_trees.md' },
      { filename: '13.1_lists.md' },
      { filename: 'learn_summary.md', prepend: true },
      { filename: 'index.md' },
      { filename: 'appendix.md' },
    ];

    const numericSorted = sortScannedEntries(sample, 'numeric').map((e) => e.filename);
    expect(numericSorted.slice(0, 2)).toEqual(['learn_summary.md', 'index.md']);
    expect(numericSorted.indexOf('2_basics.md')).toBeLessThan(numericSorted.indexOf('10_advanced.md'));
    expect(numericSorted.indexOf('06_cmake.md')).toBeLessThan(numericSorted.indexOf('06b_extra.md'));
    expect(numericSorted.indexOf('13.1_lists.md')).toBeLessThan(numericSorted.indexOf('13.2_trees.md'));
    expect(numericSorted.at(-1)).toBe('appendix.md');

    const chapterSorted = sortScannedEntries(
      [
        { filename: 'ch10_time.md' },
        { filename: 'ch02_concepts.md' },
        { filename: 'ch00_front.md' },
        { filename: 'index.md' },
      ],
      'chapter'
    ).map((e) => e.filename);
    expect(chapterSorted).toEqual([
      'index.md',
      'ch00_front.md',
      'ch02_concepts.md',
      'ch10_time.md',
    ]);

    const alphaSorted = sortScannedEntries(
      [
        { filename: 'zeta.md' },
        { filename: 'alpha.md' },
        { filename: 'pinned.md', prepend: true },
        { filename: 'beta.md' },
      ],
      'alpha'
    ).map((e) => e.filename);
    expect(alphaSorted).toEqual(['pinned.md', 'alpha.md', 'beta.md', 'zeta.md']);
  });
});

describe('walkDirectorySafe & scanVault', () =>
{
  let vaultRoot: string;

  beforeAll(() =>
  {
    vaultRoot = createTempDir('techdocs-vault-');

    const bookDir = path.join(vaultRoot, 'book');
    const nestedDir = path.join(bookDir, 'nested');
    const ignoredObsidian = path.join(bookDir, '.obsidian');
    const ignoredArchive = path.join(bookDir, '_archive');
    fs.mkdirSync(nestedDir, { recursive: true });
    fs.mkdirSync(ignoredObsidian, { recursive: true });
    fs.mkdirSync(ignoredArchive, { recursive: true });

    fs.writeFileSync(path.join(bookDir, 'ch01_intro.md'), '# Ch1\n');
    fs.writeFileSync(path.join(bookDir, 'ch02_core.md'), '# Ch2\n');
    fs.writeFileSync(path.join(bookDir, 'INDEX.md'), '# Index\n');
    fs.writeFileSync(path.join(bookDir, '.hidden.md'), '# Hidden\n');
    fs.writeFileSync(path.join(bookDir, 'notes.txt'), 'ignored ext\n');
    fs.writeFileSync(path.join(nestedDir, 'ch03_deep.md'), '# Deep\n');
    fs.writeFileSync(path.join(ignoredObsidian, 'config.md'), '# Obsidian\n');
    fs.writeFileSync(path.join(ignoredArchive, 'old.md'), '# Archive\n');

    fs.writeFileSync(path.join(vaultRoot, 'master_summary.md'), '# Master Summary\n');

    const autoDir = path.join(vaultRoot, '00_Knowledge_Web');
    const subColDir = path.join(autoDir, 'stm32_notes');
    fs.mkdirSync(subColDir, { recursive: true });
    fs.writeFileSync(path.join(autoDir, '01_arch.html'), '<html><body>Arch</body></html>');
    fs.writeFileSync(
      path.join(subColDir, '_meta.json'),
      JSON.stringify({
        title: 'STM32 Notes',
        icon: '🔌',
        tag: 'STM32',
        category: 'Embedded Hardware',
        subcategory: 'MCU',
        sort: 'alpha',
      })
    );
    fs.writeFileSync(path.join(subColDir, 'b_timer.md'), '# Timer\n');
    fs.writeFileSync(path.join(subColDir, 'a_gpio.md'), '# GPIO\n');
  });

  afterAll(() =>
  {
    for (const dir of tempRoots)
    {
      try
      {
        fs.rmSync(dir, { recursive: true, force: true });
      }
      catch
      {
        // Best-effort cleanup
      }
    }
  });

  it('respects skipFiles, ignored dirs, hidden files, and recursive flag', () =>
  {
    const bookDir = path.join(vaultRoot, 'book');

    const flat = walkDirectorySafe(bookDir, false, ['INDEX.md']);
    expect(flat.map((f) => f.filename)).toEqual(['ch01_intro.md', 'ch02_core.md']);

    const deep = walkDirectorySafe(bookDir, true, ['INDEX.md']);
    expect(deep.map((f) => f.relPath)).toEqual([
      'ch01_intro.md',
      'ch02_core.md',
      'nested/ch03_deep.md',
    ]);

    const skippedDir = walkDirectorySafe(bookDir, true, ['INDEX.md'], ['nested']);
    expect(skippedDir.map((f) => f.relPath)).toEqual([
      'ch01_intro.md',
      'ch02_core.md',
    ]);
  });

  it('prevents infinite loops across directory symlink/junction cycles', () =>
  {
    const cycleRoot = createTempDir('techdocs-cycle-');
    const subDir = path.join(cycleRoot, 'sub');
    fs.mkdirSync(subDir, { recursive: true });
    fs.writeFileSync(path.join(cycleRoot, '01_root.md'), '# Root\n');
    fs.writeFileSync(path.join(subDir, '02_sub.md'), '# Sub\n');

    const loopLink = path.join(subDir, 'loop_to_root');
    const created = tryCreateDirLoop(loopLink, cycleRoot);

    if (created)
    {
      const walked = walkDirectorySafe(cycleRoot, true, []);
      expect(walked.map((f) => f.filename)).toEqual(['01_root.md', '02_sub.md']);
      return;
    }

    // Fallback when sandbox/OS forbids creating symlinks or junctions:
    // simulate `sub` resolving back to `cycleRoot` via fs.realpathSync
    const origRealpathSync = fs.realpathSync;
    const resolvedRoot = origRealpathSync(cycleRoot);
    const spy = vi.spyOn(fs, 'realpathSync').mockImplementation(((targetPath: fs.PathLike) =>
    {
      if (path.resolve(String(targetPath)) === path.resolve(subDir))
      {
        return resolvedRoot;
      }
      return origRealpathSync(targetPath);
    }) as typeof fs.realpathSync);

    try
    {
      const walked = walkDirectorySafe(cycleRoot, true, []);
      expect(walked.map((f) => f.filename)).toEqual(['01_root.md']);
    }
    finally
    {
      spy.mockRestore();
    }
  });

  it('scans configured collections, extraFiles, and autoDiscover sub-collections', () =>
  {
    const config: SourcesConfig =
    {
      vaultRoot,
      autoDiscover:
      {
        enabled: true,
        root: '00_Knowledge_Web',
        defaultCollectionId: 'knowledge_notes',
        title: 'Knowledge Notes',
        icon: '🧠',
        tag: 'Notes',
        description: 'Auto notes',
        sort: 'numeric',
      },
      collections:
      [
        {
          id: 'book_col',
          title: 'Book Collection',
          icon: '📘',
          tag: 'Book',
          description: 'Test book',
          sourceDir: 'book',
          sort: 'chapter',
          recursive: false,
          skipFiles: ['INDEX.md'],
          skipDirs: [],
          extraFiles:
          [
            {
              path: 'master_summary.md',
              slug: 'master_summary',
              tag: 'Master',
              prepend: true,
            },
          ],
        },
      ],
    };

    const result = scanVault(config);
    expect(result.collections.map((c) => c.id)).toEqual([
      'book_col',
      'knowledge_notes',
      'stm32_notes',
    ]);

    const bookDocs = result.docs.filter((d) => d.collectionId === 'book_col');
    expect(bookDocs.map((d) => d.slug)).toEqual(['master_summary', 'ch01_intro', 'ch02_core']);
    expect(bookDocs[0].tag).toBe('Master');
    expect(bookDocs[0].prepend).toBe(true);
    expect(bookDocs[0].docOrder).toBe(0);

    const knDocs = result.docs.filter((d) => d.collectionId === 'knowledge_notes');
    expect(knDocs).toHaveLength(1);
    expect(knDocs[0].mode).toBe('standalone');
    expect(knDocs[0].slug).toBe('01_arch');

    const stmDocs = result.docs.filter((d) => d.collectionId === 'stm32_notes');
    expect(stmDocs.map((d) => d.slug)).toEqual(['a_gpio', 'b_timer']);
    expect(stmDocs[0].tag).toBe('STM32');

    const bookCol = result.collections.find((c) => c.id === 'book_col');
    expect(bookCol?.category).toBe('General');
    expect(bookCol?.subcategory).toBe('');
    const stmCol = result.collections.find((c) => c.id === 'stm32_notes');
    expect(stmCol?.category).toBe('Embedded Hardware');
    expect(stmCol?.subcategory).toBe('MCU');

    const updatedBookConfig: SourcesConfig =
    {
      ...config,
      collections: config.collections.map((c) => ({
        ...c,
        category: 'Books',
        subcategory: 'OS',
      })),
    };
    const rescan = scanVault(updatedBookConfig);
    const updatedBookCol = rescan.collections.find((c) => c.id === 'book_col');
    expect(updatedBookCol?.configHash).not.toBe(bookCol?.configHash);
  });
});

describe('lifecycle config commands', () =>
{
  it('supports addCollection and removeCollection round-trip on temp config', () =>
  {
    const workDir = createTempDir('techdocs-lifecycle-');
    const vaultDir = path.join(workDir, 'vault');
    const newColDir = path.join(vaultDir, 'embedded_rust');
    fs.mkdirSync(newColDir, { recursive: true });
    fs.writeFileSync(path.join(newColDir, '01_hal.md'), '# HAL\n');

    const configPath = path.join(workDir, 'sources.config.json');
    const initialConfig: SourcesConfig =
    {
      vaultRoot: vaultDir,
      autoDiscover:
      {
        enabled: true,
        root: '00_Knowledge_Web',
        defaultCollectionId: 'knowledge_notes',
        title: 'Knowledge',
        icon: '🧠',
        tag: 'Knowledge',
        description: 'Auto',
        sort: 'numeric',
      },
      collections: [],
    };
    fs.writeFileSync(configPath, JSON.stringify(initialConfig, null, 2), 'utf-8');

    const afterAdd = addCollection(configPath,
    {
      id: 'embedded_rust',
      sourceDir: 'embedded_rust',
      title: 'Embedded Rust',
      icon: '🦀',
      tag: 'EmbRust',
      category: 'Programming Language Knowledge',
      subcategory: 'Rust',
      sort: 'numeric',
    });

    expect(afterAdd.collections).toHaveLength(1);
    expect(afterAdd.collections[0].id).toBe('embedded_rust');
    expect(afterAdd.collections[0].category).toBe('Programming Language Knowledge');
    expect(afterAdd.collections[0].subcategory).toBe('Rust');
    expect(loadSourcesConfig(configPath).collections).toHaveLength(1);

    expect(() =>
      addCollection(configPath,
      {
        id: 'embedded_rust',
        sourceDir: 'embedded_rust',
        title: 'Duplicate',
      })
    ).toThrow(/already exists/);

    expect(() =>
      addCollection(configPath,
      {
        id: 'missing_dir_col',
        sourceDir: 'does_not_exist',
        title: 'Missing',
      })
    ).toThrow(/does not exist/);

    const afterRemove = removeCollection(configPath, 'embedded_rust');
    expect(afterRemove.collections).toHaveLength(0);
    expect(loadSourcesConfig(configPath).collections).toHaveLength(0);

    expect(() => removeCollection(configPath, 'embedded_rust')).toThrow(/not found/);
  });

  it('validates linkExternalFolder dryRun and junction creation', () =>
  {
    const workDir = createTempDir('techdocs-link-');
    const vaultDir = path.join(workDir, 'vault');
    const externalDir = path.join(workDir, 'external_notes');
    fs.mkdirSync(vaultDir, { recursive: true });
    fs.mkdirSync(externalDir, { recursive: true });
    fs.writeFileSync(path.join(externalDir, '01_dma.md'), '# DMA\n');

    const configPath = path.join(workDir, 'sources.config.json');
    const config: SourcesConfig =
    {
      vaultRoot: vaultDir,
      autoDiscover:
      {
        enabled: true,
        root: '00_Knowledge_Web',
        defaultCollectionId: 'knowledge_notes',
        title: 'Knowledge',
        icon: '🧠',
        tag: 'Knowledge',
        description: 'Auto',
        sort: 'numeric',
      },
      collections: [],
    };
    fs.writeFileSync(configPath, JSON.stringify(config, null, 2), 'utf-8');

    const dry = linkExternalFolder(configPath,
    {
      targetAbsDir: externalDir,
      name: 'dma_notes',
      title: 'DMA Notes',
      icon: '⚡',
      tag: 'DMA',
      dryRun: true,
    });
    expect(dry.executed).toBe(false);
    expect(dry.junctionPath).toBe(path.join(vaultDir, '00_Knowledge_Web', 'dma_notes'));
    expect(dry.metaPath).toBe(path.join(vaultDir, '00_Knowledge_Web', 'dma_notes', '_meta.json'));
    expect(fs.existsSync(dry.junctionPath)).toBe(false);

    expect(() =>
      linkExternalFolder(configPath,
      {
        targetAbsDir: externalDir,
        name: '../bad-name',
        dryRun: true,
      })
    ).toThrow(/Invalid link name/);

    expect(() =>
      linkExternalFolder(configPath,
      {
        targetAbsDir: path.join(workDir, 'missing_dir'),
        name: 'missing_dir',
        dryRun: true,
      })
    ).toThrow(/does not exist/);

    try
    {
      const live = linkExternalFolder(configPath,
      {
        targetAbsDir: externalDir,
        name: 'dma_notes',
        title: 'DMA Notes',
        icon: '⚡',
        tag: 'DMA',
        category: 'Embedded Hardware',
        subcategory: 'STM32',
        dryRun: false,
      });
      expect(live.executed).toBe(true);
      expect(fs.existsSync(live.junctionPath)).toBe(true);

      const scanned = scanVault(loadSourcesConfig(configPath));
      expect(scanned.collections.map((c) => c.id)).toContain('dma_notes');
      const dmaCol = scanned.collections.find((c) => c.id === 'dma_notes');
      expect(dmaCol?.category).toBe('Embedded Hardware');
      expect(dmaCol?.subcategory).toBe('STM32');
      expect(scanned.docs.find((d) => d.collectionId === 'dma_notes')?.slug).toBe('01_dma');
    }
    catch (err)
    {
      const msg = err instanceof Error ? err.message : String(err);
      if (!/Access is denied|EPERM|EACCES/i.test(msg))
      {
        throw err;
      }
    }
  });
});

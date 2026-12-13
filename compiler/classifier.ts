export type FencedBlockKind = 'source-code' | 'file-tree' | 'terminal-block' | 'ascii-diagram';

export interface ClassifiedBlock
{
  kind: FencedBlockKind;
  lang: string;
}

export const SOURCE_CODE_LANGS = new Set<string>([
  'c',
  'cpp',
  'c++',
  'h',
  'hpp',
  'rust',
  'rs',
  'python',
  'py',
  'bash',
  'sh',
  'zsh',
  'powershell',
  'ps1',
  'toml',
  'cmake',
  'makefile',
  'make',
  'json',
  'yaml',
  'yml',
  'asm',
  'sql',
  'ts',
  'typescript',
  'js',
  'javascript',
  'html',
  'css',
  'xml',
  'diff',
  'ini',
  'glsl',
  'markdown',
  'md',
  'mdx',
  'capnp',
  'proto',
  'protobuf',
  'ignore',
  'no_run',
  'compile_fail',
  'should_panic',
]);

const PLAIN_TEXT_LANGS = new Set<string>(['', 'text', 'txt']);
const TERMINAL_LANGS = new Set<string>([
  'console',
  'shell-session',
  'output',
  'terminal',
  'dmesg',
]);

const TREE_BRANCH_RE = /├──|└──/;
const ENCLOSED_BOX_CORNER_RE = /[┌┐┘╔╗╚╝]/;
const UNICODE_BOX_RE = /[┌┐└┘├┤┬┴┼╔╗╚╝═║]|─{3,}|^\s*│.*│\s*$/m;
const ASCII_BOX_RE = /\+[-=]{2,}(?:[^+\n]*[-=]{2,})?\+/;
const SHELL_PROMPT_RE = /^(?:%|root#|\$)\s+\S/m;
const KERNEL_LOG_RE = /Linux version |BIOS-e820:|^\[\s*\d+\.\d+\]\s/m;
const FLOW_ARROW_RE = /(?:-->|<--|--->|<---|==>|===|<-+|-+>|──+►|◄──+|──+→|←──+|[▼▲])/;

function isPlainTextLang(lang: string): boolean
{
  return PLAIN_TEXT_LANGS.has(lang);
}

function hasAsciiDiagramArt(content: string): boolean
{
  if (UNICODE_BOX_RE.test(content) || ASCII_BOX_RE.test(content))
  {
    return true;
  }

  const lines = content.split('\n');
  let pipeBoxLines = 0;
  let arrowLines = 0;

  for (const line of lines)
  {
    if (/^\s*\|.*\|\s*$/.test(line))
    {
      pipeBoxLines++;
    }
    if (FLOW_ARROW_RE.test(line) || /^\s*[|v^]\s*$/.test(line))
    {
      arrowLines++;
    }
  }

  if (pipeBoxLines >= 2)
  {
    return true;
  }

  return lines.length >= 2 && arrowLines >= 2;
}

export function classifyFencedBlock(rawLang: string, content: string): ClassifiedBlock
{
  const lang = rawLang.trim().toLowerCase().split(/\s+/)[0] ?? '';

  // 1. File tree
  if (
    lang === 'tree' ||
    lang === 'file-tree' ||
    (isPlainTextLang(lang) && TREE_BRANCH_RE.test(content) && !ENCLOSED_BOX_CORNER_RE.test(content))
  )
  {
    return { kind: 'file-tree', lang };
  }

  // 2. Terminal block
  if (
    TERMINAL_LANGS.has(lang) ||
    (isPlainTextLang(lang) && (SHELL_PROMPT_RE.test(content) || KERNEL_LOG_RE.test(content)))
  )
  {
    return { kind: 'terminal-block', lang };
  }

  // 3. ASCII / Unicode diagram (when not a recognized source-code language)
  if (!SOURCE_CODE_LANGS.has(lang) && hasAsciiDiagramArt(content))
  {
    return { kind: 'ascii-diagram', lang };
  }

  // 4. Recognized source-code language
  if (SOURCE_CODE_LANGS.has(lang))
  {
    return { kind: 'source-code', lang };
  }

  // 5. Fallback for empty / plain text / unknown non-code blocks
  if (hasAsciiDiagramArt(content))
  {
    return { kind: 'ascii-diagram', lang };
  }

  return { kind: 'terminal-block', lang };
}

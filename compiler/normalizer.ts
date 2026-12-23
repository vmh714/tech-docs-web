export interface NormalizedMarkdownResult
{
  markdown: string;
  title: string;
  strippedObsidianHeader: boolean;
  strippedPdfToc: boolean;
  strippedDeadAnchors: number;
  brokenFenceCount: number;
}

const TECH_ACRONYMS = new Map<string, string>([
  ['API', 'API'],
  ['CPU', 'CPU'],
  ['DMA', 'DMA'],
  ['ECU', 'ECU'],
  ['ELF', 'ELF'],
  ['FFI', 'FFI'],
  ['GCC', 'GCC'],
  ['GDB', 'GDB'],
  ['HAL', 'HAL'],
  ['IPC', 'IPC'],
  ['MCU', 'MCU'],
  ['OS', 'OS'],
  ['POSIX', 'POSIX'],
  ['RAII', 'RAII'],
  ['RTOS', 'RTOS'],
  ['STM32', 'STM32'],
  ['TCP/IP', 'TCP/IP'],
  ['UART', 'UART'],
  ['USB', 'USB'],
  ['UTF-8', 'UTF-8'],
  ['C++', 'C++'],
  ['OOP', 'OOP'],
  ['STL', 'STL'],
  ['TLPI', 'TLPI'],
  ['ELDD', 'ELDD'],
  ['LDD3', 'LDD3'],
  ['ACL', 'ACL'],
  ['FIFO', 'FIFO'],
  ['PTY', 'PTY'],
  ['RAM', 'RAM'],
  ['ROM', 'ROM'],
  ['ABI', 'ABI'],
  ['ODR', 'ODR'],
  ['SFINAE', 'SFINAE'],
  ['UB', 'UB'],
  ['WCET', 'WCET'],
  ['SIMD', 'SIMD'],
  ['UID', 'UID'],
  ['GID', 'GID'],
  ['PID', 'PID'],
  ['I/O', 'I/O'],
  ['UI', 'UI'],
  ['RX', 'RX'],
  ['TX', 'TX'],
  ['CLI', 'CLI'],
  ['SDK', 'SDK'],
  ['HTML', 'HTML'],
  ['SVG', 'SVG'],
  ['SQL', 'SQL'],
  ['V4L2', 'V4L2'],
  ['QML', 'QML'],
  ['MVVM', 'MVVM'],
  ['PMR', 'PMR'],
  ['RTTI', 'RTTI'],
  ['TMP', 'TMP'],
  ['NLL', 'NLL'],
]);

const LEADING_EMOJI_RE = /^(?:[\u{1F300}-\u{1FAFF}\u2600-\u27BF\s]|\uFE0F|\u200D)+/u;
const COURSE_PREFIX_RES = [
  /^(?:khóa\s+học\s+(?:lập\s+trình\s+)?[^:]+:\s*)/iu,
  /^(?:bài\s+giảng(?:\s+c\+\+|\s+rust|\s+nâng\s+cao)?(?:\s+\d+)?\s*[:.\-–—]\s*)/iu,
  /^(?:lesson\s+\d+\s*[:.\-–—]\s*)/iu,
];

function stripCoursePrefixesAndEmojis(input: string): string
{
  let result = input.trim();
  let changed = true;

  while (changed)
  {
    changed = false;
    const withoutEmoji = result.replace(LEADING_EMOJI_RE, '').trim();
    if (withoutEmoji !== result)
    {
      result = withoutEmoji;
      changed = true;
    }

    for (const prefixRe of COURSE_PREFIX_RES)
    {
      const withoutPrefix = result.replace(prefixRe, '').trim();
      if (withoutPrefix !== result)
      {
        result = withoutPrefix;
        changed = true;
      }
    }
  }

  return result;
}

function toVietnameseTitleWord(word: string): string
{
  if (word.length === 0)
  {
    return word;
  }

  const upperKey = word.toLocaleUpperCase('vi-VN');
  const acronym = TECH_ACRONYMS.get(upperKey);
  if (acronym !== undefined)
  {
    return acronym;
  }

  if (word.includes('-') || word.includes('/'))
  {
    return word
      .split(/([-/])/)
      .map((part) => (part === '-' || part === '/' ? part : toVietnameseTitleWord(part)))
      .join('');
  }

  const chars = Array.from(word);
  const first = chars[0].toLocaleUpperCase('vi-VN');
  const rest = chars.slice(1).join('').toLocaleLowerCase('vi-VN');
  return first + rest;
}

function smartTitleCaseToken(token: string): string
{
  const match = token.match(/^([(\[{"'“‘«]*)(.*?)([)\]},"';:.!?»”’—–]*)$/);
  if (!match)
  {
    return toVietnameseTitleWord(token);
  }

  const prefix = match[1];
  const core = match[2];
  const suffix = match[3];

  if (core.length === 0)
  {
    return token;
  }

  return prefix + toVietnameseTitleWord(core) + suffix;
}

export function normalizeTitle(rawTitle: string): string
{
  const cleaned = stripCoursePrefixesAndEmojis(rawTitle);
  if (cleaned.length === 0)
  {
    return '';
  }

  const upperCount = (cleaned.match(/\p{Lu}/gu) ?? []).length;
  const lowerCount = (cleaned.match(/\p{Ll}/gu) ?? []).length;
  const totalLetters = upperCount + lowerCount;

  if (totalLetters > 0 && upperCount / totalLetters > 0.75)
  {
    return cleaned
      .split(/\s+/)
      .map((token) => smartTitleCaseToken(token))
      .join(' ')
      .trim();
  }

  return cleaned.replace(/\s+/g, ' ').trim();
}

function titleFromFilename(filename: string): string
{
  const base = filename
    .replace(/^.*[\\/]/, '')
    .replace(/\.md$/i, '')
    .replace(/[_-]+/g, ' ')
    .trim();

  if (base.length === 0)
  {
    return 'Untitled';
  }

  return base
    .split(/\s+/)
    .map((token) => smartTitleCaseToken(token))
    .join(' ');
}

function stripBlockquotePrefix(line: string): string
{
  return line.replace(/^(?:\s{0,3}>\s?)+/, '');
}

function isFenceOpen(line: string): { char: string; len: number } | null
{
  const stripped = stripBlockquotePrefix(line);
  const match = stripped.match(/^\s{0,3}(`{3,}|~{3,})(.*)$/);
  if (!match)
  {
    return null;
  }

  const marker = match[1];
  const info = match[2];
  if (marker.startsWith('`') && info.includes('`'))
  {
    return null;
  }

  return { char: marker[0], len: marker.length };
}

function isFenceClose(line: string, char: string, len: number): boolean
{
  const stripped = stripBlockquotePrefix(line);
  const escaped = char === '`' ? '`' : '~';
  const closeRe = new RegExp(`^\\s{0,3}${escaped}{${len},}\\s*$`);
  return closeRe.test(stripped);
}

function stripLeadingNavCallouts(lines: string[]): { lines: string[]; stripped: boolean }
{
  const scanLimit = Math.min(lines.length, 20);
  const out: string[] = [];
  let stripped = false;
  let i = 0;

  while (i < lines.length)
  {
    if (i < scanLimit && /^>\s*\[![A-Za-z0-9_-]+\]/i.test(lines[i]))
    {
      let end = i + 1;
      while (end < lines.length && /^>/.test(lines[end]))
      {
        end++;
      }

      const blockText = lines.slice(i, end).join('\n');
      const hasWikiLink = /\[\[[^\]]+\]\]/.test(blockText);
      const isNavHeader = /^>\s*\[!(?:INFO|NOTE)\]\s*(?:Liên kết Lộ trình|Mục lục)/i.test(lines[i]);

      if (hasWikiLink || isNavHeader)
      {
        stripped = true;
        i = end;

        // Skip immediate blank lines and optional standalone HR separator after stripped nav callout
        let lookahead = i;
        while (lookahead < lines.length && lines[lookahead].trim() === '')
        {
          lookahead++;
        }
        if (lookahead < lines.length && /^(?:---|\*\*\*|___)\s*$/.test(lines[lookahead]))
        {
          i = lookahead + 1;
        }
        continue;
      }
    }

    out.push(lines[i]);
    i++;
  }

  return { lines: out, stripped };
}

function stripTopPdfTocTable(lines: string[]): { lines: string[]; stripped: boolean }
{
  const scanLimit = Math.min(lines.length, 40);
  let i = 0;
  let stripped = false;
  const out: string[] = [];

  while (i < lines.length)
  {
    if (
      !stripped &&
      i < scanLimit &&
      i + 2 < lines.length &&
      /^\|.+\|\s*$/.test(lines[i]) &&
      /^\|[\s:|-]+\|\s*$/.test(lines[i + 1])
    )
    {
      const headerLine = lines[i];
      let end = i + 2;
      let pageRowCount = 0;
      let totalRowCount = 0;

      while (end < lines.length && /^\|.*\|\s*$/.test(lines[end]))
      {
        totalRowCount++;
        if (/\|\s*\d+\s*\|\s*$/.test(lines[end]))
        {
          pageRowCount++;
        }
        end++;
      }

      const isKnownTocHeader =
        /^\|\s*(?:trong\s+chương\s+này|in\s+this\s+chapter|mục\s+lục|table\s+of\s+contents)\b/i.test(
          headerLine
        );
      const allRowsHavePageNums = totalRowCount >= 2 && pageRowCount === totalRowCount;

      if (totalRowCount >= 1 && (isKnownTocHeader || allRowsHavePageNums))
      {
        stripped = true;
        i = end;
        continue;
      }
    }

    out.push(lines[i]);
    i++;
  }

  return { lines: out, stripped };
}

const VALID_FENCE_INFO_RE =
  /^[a-z0-9][a-z0-9_+#.-]{0,19}(?:\s+[a-z_][a-z0-9_-]*=(?:"[^"\r\n]{1,40}"|'[^'\r\n]{1,40}'|[^\s"']{1,40}))?$/i;

function isStrayProseOpener(line: string): boolean
{
  const stripped = stripBlockquotePrefix(line);
  const match = stripped.match(/^\s{0,3}(`{3,})(.*)$/);
  if (!match)
  {
    return false;
  }

  const info = match[2];
  if (info.includes('`'))
  {
    return false;
  }

  const trimmed = info.trim();
  if (trimmed.length === 0)
  {
    return false;
  }

  return !VALID_FENCE_INFO_RE.test(trimmed);
}

function stripBackticksPreservingBlockquote(line: string): string
{
  const bqMatch = line.match(/^((?:\s{0,3}>\s?)*)(.*)$/);
  const prefix = bqMatch ? bqMatch[1] : '';
  const rest = bqMatch ? bqMatch[2] : line;
  return prefix + rest.replace(/^\s{0,3}`{3,}\s*/, '');
}

function stripStrayProseOpeners(lines: string[]): string[]
{
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;

  return lines.map((line) =>
  {
    if (!inFence)
    {
      if (isStrayProseOpener(line))
      {
        return stripBackticksPreservingBlockquote(line);
      }

      const open = isFenceOpen(line);
      if (open)
      {
        inFence = true;
        fenceChar = open.char;
        fenceLen = open.len;
      }
      return line;
    }

    if (isFenceClose(line, fenceChar, fenceLen))
    {
      inFence = false;
      fenceChar = '';
      fenceLen = 0;
    }

    return line;
  });
}

function stripEmptyFencedBlocks(lines: string[]): string[]
{
  const out: string[] = [];
  let i = 0;

  while (i < lines.length)
  {
    const open = isFenceOpen(lines[i]);
    if (open)
    {
      let closeIdx = -1;
      for (let j = i + 1; j < lines.length; j++)
      {
        if (isFenceClose(lines[j], open.char, open.len))
        {
          closeIdx = j;
          break;
        }
      }

      if (closeIdx !== -1)
      {
        let hasNonWhitespace = false;
        for (let k = i + 1; k < closeIdx; k++)
        {
          if (stripBlockquotePrefix(lines[k]).trim().length > 0)
          {
            hasNonWhitespace = true;
            break;
          }
        }

        if (!hasNonWhitespace)
        {
          i = closeIdx + 1;
          continue;
        }

        for (let k = i; k <= closeIdx; k++)
        {
          out.push(lines[k]);
        }
        i = closeIdx + 1;
        continue;
      }

      for (let k = i; k < lines.length; k++)
      {
        out.push(lines[k]);
      }
      break;
    }

    out.push(lines[i]);
    i++;
  }

  return out;
}

function replaceDeadPageAnchors(lines: string[]): { lines: string[]; count: number }
{
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;
  let count = 0;

  const out = lines.map((line) =>
  {
    if (!inFence)
    {
      const open = isFenceOpen(line);
      if (open)
      {
        inFence = true;
        fenceChar = open.char;
        fenceLen = open.len;
        return line;
      }

      return line.replace(/\[([^\]]+)\]\(#page-\d+-\d+\)/g, (_match, label: string) =>
      {
        count++;
        return label;
      });
    }

    if (isFenceClose(line, fenceChar, fenceLen))
    {
      inFence = false;
      fenceChar = '';
      fenceLen = 0;
    }

    return line;
  });

  return { lines: out, count };
}

const PREPROCESSOR_IN_FENCE_RE =
  /^((?:\s{0,3}>\s?)*)##\s*(include|define|ifdef|ifndef|endif|elif|else|undef|pragma)\b(.*)$/i;

function repairPreprocessorLinesInFences(lines: string[]): string[]
{
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;

  return lines.map((line) =>
  {
    if (!inFence)
    {
      const open = isFenceOpen(line);
      if (open)
      {
        inFence = true;
        fenceChar = open.char;
        fenceLen = open.len;
      }
      return line;
    }

    if (isFenceClose(line, fenceChar, fenceLen))
    {
      inFence = false;
      fenceChar = '';
      fenceLen = 0;
      return line;
    }

    return line.replace(
      PREPROCESSOR_IN_FENCE_RE,
      (_match, bqPrefix: string, keyword: string, rest: string) =>
        `${bqPrefix}#${keyword.toLowerCase()}${rest}`
    );
  });
}

const BROKEN_PREPROCESSOR_HEADING_RE = /^##\s*(?:include|define)\b/;
const NESTED_LANG_FENCE_RE = /^\s{0,3}(`{3,}|~{3,})[A-Za-z0-9_+#.-]+/;

function countBrokenFences(lines: string[]): number
{
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;
  let brokenCount = 0;

  for (const line of lines)
  {
    if (!inFence)
    {
      const open = isFenceOpen(line);
      if (open)
      {
        inFence = true;
        fenceChar = open.char;
        fenceLen = open.len;
        continue;
      }

      const stripped = stripBlockquotePrefix(line);
      if (BROKEN_PREPROCESSOR_HEADING_RE.test(stripped))
      {
        brokenCount++;
      }
    }
    else if (isFenceClose(line, fenceChar, fenceLen))
    {
      inFence = false;
      fenceChar = '';
      fenceLen = 0;
    }
    else
    {
      const stripped = stripBlockquotePrefix(line);
      const nestedMatch = NESTED_LANG_FENCE_RE.exec(stripped);
      if (nestedMatch)
      {
        const innerMarker = nestedMatch[1];
        if (innerMarker[0] === fenceChar && innerMarker.length >= fenceLen)
        {
          brokenCount++;
        }
      }
    }
  }

  return brokenCount + (inFence ? 1 : 0);
}

function extractAndNormalizeH1(
  lines: string[],
  filename: string
): { lines: string[]; title: string }
{
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;

  for (let i = 0; i < lines.length; i++)
  {
    const line = lines[i];
    if (!inFence)
    {
      const open = isFenceOpen(line);
      if (open)
      {
        inFence = true;
        fenceChar = open.char;
        fenceLen = open.len;
        continue;
      }

      const h1Match = line.match(/^#\s+(.+)$/);
      if (h1Match)
      {
        const normalized = normalizeTitle(h1Match[1]);
        const title = normalized.length > 0 ? normalized : titleFromFilename(filename);
        const updated = [...lines];
        updated[i] = `# ${title}`;
        return { lines: updated, title };
      }
    }
    else if (isFenceClose(line, fenceChar, fenceLen))
    {
      inFence = false;
      fenceChar = '';
      fenceLen = 0;
    }
  }

  return { lines, title: titleFromFilename(filename) };
}

function collapseExcessBlankLines(lines: string[]): string[]
{
  const out: string[] = [];
  let blankStreak = 0;
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;

  for (const line of lines)
  {
    if (!inFence)
    {
      const open = isFenceOpen(line);
      if (open)
      {
        inFence = true;
        fenceChar = open.char;
        fenceLen = open.len;
        blankStreak = 0;
        out.push(line);
        continue;
      }

      if (line.trim() === '')
      {
        blankStreak++;
        if (blankStreak <= 1 && out.length > 0)
        {
          out.push('');
        }
      }
      else
      {
        blankStreak = 0;
        out.push(line);
      }
    }
    else
    {
      out.push(line);
      if (isFenceClose(line, fenceChar, fenceLen))
      {
        inFence = false;
        fenceChar = '';
        fenceLen = 0;
      }
    }
  }

  while (out.length > 0 && out[out.length - 1] === '')
  {
    out.pop();
  }

  return out;
}

export function normalizeMarkdown(rawMd: string, filename: string): NormalizedMarkdownResult
{
  // 1) Normalize CRLF / stray CR -> LF and strip optional UTF-8 BOM
  let text = rawMd.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  let strippedObsidianHeader = false;

  // 2) Strip leading Obsidian YAML frontmatter
  const frontmatterMatch = text.match(/^---\n(?:[\s\S]*?\n)?---(?:\n|$)/);
  if (frontmatterMatch)
  {
    text = text.slice(frontmatterMatch[0].length).replace(/^\n+/, '');
    strippedObsidianHeader = true;
  }

  let lines = text.split('\n');

  // 3) Strip leading Obsidian navigation callout within first 20 lines
  const navResult = stripLeadingNavCallouts(lines);
  lines = navResult.lines;
  if (navResult.stripped)
  {
    strippedObsidianHeader = true;
  }

  // 4) Strip PDF-extracted print TOC table at top of file
  const tocResult = stripTopPdfTocTable(lines);
  lines = tocResult.lines;
  const strippedPdfToc = tocResult.stripped;

  // 5) Clean PDF extraction noise (stray inline backtick-fence prose openers & empty fenced blocks)
  lines = stripStrayProseOpeners(lines);
  lines = stripEmptyFencedBlocks(lines);

  // 6) Replace dead PDF page anchors [label](#page-XX-0) -> label
  const anchorResult = replaceDeadPageAnchors(lines);
  lines = anchorResult.lines;
  const strippedDeadAnchors = anchorResult.count;

  // 7) Repair PDF-corrupted C/C++ preprocessor headings inside fenced code blocks
  lines = repairPreprocessorLinesInFences(lines);

  // 8) Detect broken fences outside normal closed code blocks
  const brokenFenceCount = countBrokenFences(lines);

  // 9) Extract and normalize H1 title (and update first # Heading in markdown)
  const h1Result = extractAndNormalizeH1(lines, filename);
  lines = collapseExcessBlankLines(h1Result.lines);

  return {
    markdown: lines.join('\n'),
    title: h1Result.title,
    strippedObsidianHeader,
    strippedPdfToc,
    strippedDeadAnchors,
    brokenFenceCount,
  };
}

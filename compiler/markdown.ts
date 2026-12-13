import path from 'node:path';
import type { Element, ElementContent, Root as HastRoot, Text as HastText } from 'hast';
import { toString as hastToString } from 'hast-util-to-string';
import type { Blockquote, Code, Html, Link, Paragraph, PhrasingContent, Root as MdastRoot, RootContent, Text } from 'mdast';
import rehypeKatex from 'rehype-katex';
import rehypeStringify from 'rehype-stringify';
import remarkDirective from 'remark-directive';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { type BundledLanguage, type Highlighter, createHighlighter } from 'shiki';
import { unified } from 'unified';
import { visit } from 'unist-util-visit';
import { normalizeVietnameseSearchText } from '../src/lib/vietnamese.js';
import { classifyFencedBlock } from './classifier.js';
import { loadDiagramSvg, loadDiagramTitle, resolveAsciiDiagramId } from './diagrams.js';
import type { DocPayload, TocHeading } from './schemas.js';

export interface CompiledDocOutput
{
  canonicalHtml: string;
  headings: TocHeading[];
  plainText: string;
  searchAscii: string;
  asciiPendingCount: number;
  title: string;
}

export interface CompiledHtmlOutput
{
  mode: DocPayload['mode'];
  title: string;
  tag: string;
  canonicalHtml: string;
  headings: TocHeading[];
  plainText: string;
  searchAscii: string;
}

export interface DocLookupEntry
{
  collectionId: string;
  slug: string;
  mode: DocPayload['mode'];
  title?: string;
}

export interface CompileMarkdownOptions
{
  collectionId: string;
  filename: string;
  docLookupMap?: Map<string, DocLookupEntry>;
  diagramsDir?: string;
  normalizedTitle?: string;
}

interface DirectiveNode
{
  type: 'containerDirective' | 'leafDirective' | 'textDirective';
  name: string;
  attributes?: Record<string, string | null | undefined>;
  children?: unknown[];
}

const PRELOADED_SHIKI_LANGS: BundledLanguage[] = [
  'c',
  'cpp',
  'rust',
  'python',
  'bash',
  'toml',
  'cmake',
  'makefile',
  'json',
  'yaml',
  'sql',
  'typescript',
  'javascript',
  'html',
  'css',
  'xml',
  'diff',
];

const SHIKI_LANG_ALIASES: Record<string, string> = {
  'c++': 'cpp',
  h: 'c',
  hpp: 'cpp',
  rs: 'rust',
  py: 'python',
  sh: 'bash',
  zsh: 'bash',
  ps1: 'powershell',
  make: 'makefile',
  yml: 'yaml',
  ts: 'typescript',
  js: 'javascript',
};

const PRIMARY_CALLOUT_TYPES = new Set([
  'note',
  'info',
  'tip',
  'important',
  'warning',
  'caution',
]);

const ASSET_EXTENSION_RE = /\.(?:png|jpe?g|gif|svg|webp|bmp|ico|pdf|zip|tar|gz|mp4|mp3|wav)$/i;
const EXTERNAL_URL_RE = /^(?:https?:\/\/|mailto:|tel:|data:)/i;
const DANGEROUS_HTML_BLOCK_RE = /^\s*<(?:!doctype|html|head|body|script|iframe|style)\b/i;
const DANGEROUS_TAG_PAIR_RE = /<(script|iframe|style|head)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
const DANGEROUS_TAG_SINGLE_RE = /<\/?(?:!doctype|html|head|body|script|iframe|style)\b[^>]*>/gi;

let highlighterPromise: Promise<Highlighter> | null = null;

async function getShikiHighlighter(): Promise<Highlighter>
{
  if (!highlighterPromise)
  {
    highlighterPromise = createHighlighter({
      themes: ['github-light', 'github-dark'],
      langs: PRELOADED_SHIKI_LANGS,
    });
  }
  return highlighterPromise;
}

function escapeHtml(input: string): string
{
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function decodeBasicEntities(input: string): string
{
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

function stripTags(html: string): string
{
  return decodeBasicEntities(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function stripVietnameseForSlug(input: string): string
{
  return input
    .normalize('NFC')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .normalize('NFD')
    .replace(/\p{Mn}/gu, '');
}

function slugifyHeadingId(text: string, fallbackIndex: number): string
{
  const slug = stripVietnameseForSlug(text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '');

  return slug.length > 0 ? slug : `sec-${fallbackIndex}`;
}

function titleFromFilename(filename: string): string
{
  const base = path.parse(filename).name.replace(/[_-]+/g, ' ').trim();
  return base.length > 0 ? base : 'Untitled';
}

function slugifyLookupStem(stem: string): string
{
  return stripVietnameseForSlug(stem)
    .toLowerCase()
    .replace(/[^a-z0-9_\-]+/g, '_')
    .replace(/_{2,}/g, '_')
    .replace(/^_+|_+$/g, '');
}

/**
 * Builds a deterministic lookup map for resolving Obsidian `[[wikilinks]]` and relative `.md`/`.html` links.
 */
export function buildDocLookupMap(
  entries: ReadonlyArray<{
    collectionId: string;
    slug: string;
    mode: DocPayload['mode'];
    filename: string;
    sourceRelPath: string;
    title?: string;
  }>
): Map<string, DocLookupEntry>
{
  const map = new Map<string, DocLookupEntry>();

  for (const item of entries)
  {
    const entry: DocLookupEntry = {
      collectionId: item.collectionId,
      slug: item.slug,
      mode: item.mode,
      title: item.title,
    };

    const stemLower = path.parse(item.filename).name.toLowerCase();
    const slugLower = item.slug.toLowerCase();
    const relNoExtLower = item.sourceRelPath.replace(/\\/g, '/').replace(/\.[^.]+$/, '').toLowerCase();

    map.set(`col:${item.collectionId}:${stemLower}`, entry);
    map.set(`col:${item.collectionId}:${slugLower}`, entry);
    map.set(`col:${item.collectionId}:${relNoExtLower}`, entry);

    if (!map.has(`global:${stemLower}`))
    {
      map.set(`global:${stemLower}`, entry);
    }
    if (!map.has(`global:${slugLower}`))
    {
      map.set(`global:${slugLower}`, entry);
    }
    if (!map.has(`global:${relNoExtLower}`))
    {
      map.set(`global:${relNoExtLower}`, entry);
    }
  }

  return map;
}

function formatResolvedHref(entry: DocLookupEntry, anchorRaw: string): string
{
  const base = entry.mode === 'standalone'
    ? `/standalone/${entry.collectionId}/${entry.slug}`
    : `/${entry.collectionId}/${entry.slug}/`;

  if (anchorRaw.length === 0)
  {
    return base;
  }

  const trimmedAnchor = anchorRaw.trim();
  if (/^[a-z0-9_\-]+$/i.test(trimmedAnchor))
  {
    return `${base}#${trimmedAnchor}`;
  }

  return `${base}#${slugifyHeadingId(trimmedAnchor, 1)}`;
}

function resolveInternalTarget(
  rawTarget: string,
  currentCollectionId: string,
  docLookupMap?: Map<string, DocLookupEntry>
): string | null
{
  if (!docLookupMap || docLookupMap.size === 0)
  {
    return null;
  }

  const hashIdx = rawTarget.indexOf('#');
  const pathPartRaw = hashIdx >= 0 ? rawTarget.slice(0, hashIdx) : rawTarget;
  const anchorRaw = hashIdx >= 0 ? rawTarget.slice(hashIdx + 1) : '';

  let decodedPath = pathPartRaw;
  try
  {
    decodedPath = decodeURIComponent(pathPartRaw);
  }
  catch
  {
    decodedPath = pathPartRaw;
  }

  const queryIdx = decodedPath.indexOf('?');
  if (queryIdx >= 0)
  {
    decodedPath = decodedPath.slice(0, queryIdx);
  }

  const cleaned = decodedPath
    .replace(/\\/g, '/')
    .replace(/^(?:\.\.?\/)+/, '')
    .replace(/^\/+/, '')
    .replace(/\.(?:md|html?)$/i, '')
    .trim()
    .toLowerCase();

  if (cleaned.length === 0)
  {
    return null;
  }

  const baseName = path.posix.basename(cleaned);
  const slugifiedBase = slugifyLookupStem(baseName);

  const candidateKeys = [
    `col:${currentCollectionId}:${cleaned}`,
    `col:${currentCollectionId}:${baseName}`,
    `col:${currentCollectionId}:${slugifiedBase}`,
    `global:${cleaned}`,
    `global:${baseName}`,
    `global:${slugifiedBase}`,
  ];

  for (const key of candidateKeys)
  {
    const found = docLookupMap.get(key);
    if (found)
    {
      return formatResolvedHref(found, anchorRaw);
    }
  }

  return null;
}

function sanitizeMarkdownRawHtml(rawHtml: string): string
{
  if (DANGEROUS_HTML_BLOCK_RE.test(rawHtml) && !/<\/(?:script|iframe|style|head)>/i.test(rawHtml))
  {
    return '';
  }

  return rawHtml
    .replace(DANGEROUS_TAG_PAIR_RE, '')
    .replace(DANGEROUS_TAG_SINGLE_RE, '')
    .trim();
}

function remarkStripDangerousHtml()
{
  return (tree: MdastRoot): void =>
  {
    visit(tree, 'html', (node: Html, index, parent) =>
    {
      if (!parent || index === undefined)
      {
        return;
      }

      const cleaned = sanitizeMarkdownRawHtml(node.value);
      if (cleaned.length === 0)
      {
        parent.children.splice(index, 1);
        return index;
      }
      node.value = cleaned;
    });
  };
}

function makeMissingBadgeNode(children: PhrasingContent[]): PhrasingContent
{
  return {
    type: 'strong',
    data: {
      hName: 'span',
      hProperties: { className: ['doc-missing-badge'] },
    },
    children,
  };
}

function remarkObsidianLinks(
  collectionId: string,
  docLookupMap?: Map<string, DocLookupEntry>
)
{
  return (tree: MdastRoot): void =>
  {
    visit(tree, 'text', (node: Text, index, parent) =>
    {
      if (!parent || index === undefined || parent.type === 'link')
      {
        return;
      }

      if (!node.value.includes('[['))
      {
        return;
      }

      const wikiRe = /(!?)\[\[([^\]\n]+)\]\]/g;
      const replacements: PhrasingContent[] = [];
      let lastIndex = 0;
      let matched = false;

      for (const match of node.value.matchAll(wikiRe))
      {
        matched = true;
        const matchStart = match.index ?? 0;
        if (matchStart > lastIndex)
        {
          replacements.push({
            type: 'text',
            value: node.value.slice(lastIndex, matchStart),
          });
        }

        const inner = match[2] ?? '';
        const pipeIdx = inner.indexOf('|');
        const targetPart = (pipeIdx >= 0 ? inner.slice(0, pipeIdx) : inner).trim();
        const aliasPart = pipeIdx >= 0 ? inner.slice(pipeIdx + 1).trim() : '';
        const fallbackLabel = targetPart.split('#')[0].split('/').pop()?.trim() || targetPart;
        const displayText = aliasPart.length > 0 ? aliasPart : fallbackLabel;

        const resolvedHref = resolveInternalTarget(targetPart, collectionId, docLookupMap);
        if (resolvedHref)
        {
          const linkNode: Link = {
            type: 'link',
            url: resolvedHref,
            children: [{ type: 'text', value: displayText }],
          };
          replacements.push(linkNode);
        }
        else
        {
          replacements.push(makeMissingBadgeNode([{ type: 'text', value: displayText }]));
        }

        lastIndex = matchStart + match[0].length;
      }

      if (!matched)
      {
        return;
      }

      if (lastIndex < node.value.length)
      {
        replacements.push({
          type: 'text',
          value: node.value.slice(lastIndex),
        });
      }

      parent.children.splice(index, 1, ...(replacements as never[]));
      return index + replacements.length;
    });

    visit(tree, 'link', (node: Link, index, parent) =>
    {
      if (!parent || index === undefined)
      {
        return;
      }

      const url = node.url.trim();
      if (url.length === 0 || EXTERNAL_URL_RE.test(url) || url.startsWith('#'))
      {
        return;
      }

      if (url.startsWith('/'))
      {
        return;
      }

      const cleanUrl = url.split('#')[0].split('?')[0];
      if (ASSET_EXTENSION_RE.test(cleanUrl))
      {
        return;
      }

      const resolvedHref = resolveInternalTarget(url, collectionId, docLookupMap);
      if (resolvedHref)
      {
        node.url = resolvedHref;
        return;
      }

      const badge = makeMissingBadgeNode(
        node.children.length > 0 ? node.children : [{ type: 'text', value: url }]
      );
      parent.children.splice(index, 1, badge as never);
    });
  };
}

function formatCalloutTypeLabel(rawType: string): string
{
  const lower = rawType.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

function normalizeCalloutType(rawType: string): string
{
  const lower = rawType.toLowerCase();
  if (PRIMARY_CALLOUT_TYPES.has(lower))
  {
    return lower;
  }
  if (lower === 'danger' || lower === 'error' || lower === 'bug')
  {
    return 'caution';
  }
  if (lower === 'hint' || lower === 'success' || lower === 'check')
  {
    return 'tip';
  }
  if (lower === 'abstract' || lower === 'summary')
  {
    return 'info';
  }
  return lower;
}

function remarkObsidianCallouts()
{
  return (tree: MdastRoot): void =>
  {
    visit(tree, 'blockquote', (node: Blockquote) =>
    {
      if (node.children.length === 0 || node.children[0].type !== 'paragraph')
      {
        return;
      }

      const firstParagraph = node.children[0];
      if (firstParagraph.children.length === 0 || firstParagraph.children[0].type !== 'text')
      {
        return;
      }

      const firstTextNode = firstParagraph.children[0];
      const markerMatch = /^\[!([A-Za-z0-9_-]+)\](?:[ \t]+)?/.exec(firstTextNode.value);
      if (!markerMatch)
      {
        return;
      }

      const calloutType = normalizeCalloutType(markerMatch[1]);
      const restOfFirstText = firstTextNode.value.slice(markerMatch[0].length);
      firstTextNode.value = restOfFirstText;

      const titleChildren: PhrasingContent[] = [];
      const bodyChildren: PhrasingContent[] = [];
      let hitNewline = false;

      for (const child of firstParagraph.children)
      {
        if (hitNewline)
        {
          bodyChildren.push(child);
          continue;
        }

        if (child.type === 'text')
        {
          const newlineIdx = child.value.indexOf('\n');
          if (newlineIdx >= 0)
          {
            const before = child.value.slice(0, newlineIdx);
            const after = child.value.slice(newlineIdx + 1);
            if (before.length > 0)
            {
              titleChildren.push({ type: 'text', value: before });
            }
            if (after.length > 0)
            {
              bodyChildren.push({ type: 'text', value: after });
            }
            hitNewline = true;
          }
          else if (child.value.length > 0)
          {
            titleChildren.push(child);
          }
        }
        else
        {
          titleChildren.push(child);
        }
      }

      if (titleChildren.length === 0)
      {
        titleChildren.push({
          type: 'text',
          value: formatCalloutTypeLabel(calloutType),
        });
      }

      const titleNode: Paragraph = {
        type: 'paragraph',
        data: {
          hName: 'div',
          hProperties: { className: ['callout-title'] },
        },
        children: titleChildren,
      };

      const remainingBlocks = node.children.slice(1);
      const hasBodyInFirstPara = bodyChildren.some(
        (child) => child.type !== 'text' || child.value.trim().length > 0
      );

      if (hasBodyInFirstPara)
      {
        firstParagraph.children = bodyChildren;
        node.children = [titleNode, firstParagraph, ...remainingBlocks];
      }
      else
      {
        node.children = [titleNode, ...remainingBlocks];
      }

      node.data = {
        hName: 'div',
        hProperties: { className: ['callout', `callout-${calloutType}`] },
      };
    });
  };
}

function extractTextFromDirective(node: DirectiveNode): string
{
  if (!Array.isArray(node.children))
  {
    return '';
  }

  const parts: string[] = [];
  const collect = (item: unknown): void =>
  {
    if (typeof item !== 'object' || item === null)
    {
      return;
    }
    const rec = item as { value?: unknown; children?: unknown[] };
    if (typeof rec.value === 'string')
    {
      parts.push(rec.value);
    }
    if (Array.isArray(rec.children))
    {
      for (const child of rec.children)
      {
        collect(child);
      }
    }
  };

  for (const child of node.children)
  {
    collect(child);
  }

  return parts.join('\n').trim();
}

function buildDiagramCardHtml(svg: string, title: string): string
{
  const caption = title.trim().length > 0
    ? `\n  <figcaption class="diagram-caption">${escapeHtml(title.trim())}</figcaption>`
    : '';
  return `<figure class="diagram-card">\n  <div class="diagram-stage">\n${svg}\n  </div>${caption}\n</figure>`;
}

function buildAsciiFallbackHtml(content: string, title = ''): string
{
  const caption = title.trim().length > 0
    ? `\n  <figcaption class="diagram-caption">${escapeHtml(title.trim())}</figcaption>`
    : '';
  return `<figure class="ascii-diagram"><pre>${escapeHtml(content)}</pre>${caption}</figure>`;
}

function remarkDiagramDirectives(
  collectionId: string,
  diagramsDir: string | undefined,
  state: { asciiPendingCount: number }
)
{
  return (tree: MdastRoot): void =>
  {
    visit(tree, (node, index, parent) =>
    {
      if (!parent || index === undefined)
      {
        return;
      }

      if (node.type !== 'containerDirective' && node.type !== 'leafDirective')
      {
        return;
      }

      const directive = node as unknown as DirectiveNode;
      if (directive.name !== 'diagram')
      {
        return;
      }

      const diagramId = (directive.attributes?.id ?? '').trim();
      const title = (directive.attributes?.title ?? '').trim();
      const svg = diagramId.length > 0
        ? loadDiagramSvg(collectionId, diagramId, diagramsDir)
        : null;

      let htmlValue: string;
      if (svg)
      {
        htmlValue = buildDiagramCardHtml(svg, title);
      }
      else
      {
        state.asciiPendingCount += 1;
        const innerText = extractTextFromDirective(directive);
        const fallback = innerText.length > 0 ? innerText : `[Diagram pending: ${diagramId || 'unnamed'}]`;
        htmlValue = buildAsciiFallbackHtml(fallback, title);
      }

      const replacement: Html = {
        type: 'html',
        value: htmlValue,
      };
      (parent.children as RootContent[]).splice(index, 1, replacement);
    });
  };
}

async function highlightSourceCode(
  highlighter: Highlighter,
  rawLang: string,
  codeValue: string
): Promise<string>
{
  const normalizedLang = rawLang.trim().toLowerCase();
  const mappedLang = SHIKI_LANG_ALIASES[normalizedLang] ?? normalizedLang;
  const loaded = highlighter.getLoadedLanguages();

  let targetLang: string | null = loaded.includes(mappedLang) ? mappedLang : null;
  if (!targetLang && mappedLang.length > 0)
  {
    try
    {
      await highlighter.loadLanguage(mappedLang as BundledLanguage);
      targetLang = mappedLang;
    }
    catch
    {
      targetLang = null;
    }
  }

  if (targetLang)
  {
    try
    {
      return highlighter.codeToHtml(codeValue, {
        lang: targetLang,
        themes: {
          light: 'github-light',
          dark: 'github-dark',
        },
        defaultColor: false,
      });
    }
    catch
    {
      // Fall through to plain escaped code block
    }
  }

  return `<pre class="shiki"><code>${escapeHtml(codeValue)}</code></pre>`;
}

function remarkFencedBlocks(
  collectionId: string,
  diagramsDir: string | undefined,
  state: { asciiPendingCount: number }
)
{
  return async (tree: MdastRoot): Promise<void> =>
  {
    const targets: Array<{ node: Code; index: number; parent: { children: RootContent[] } }> = [];

    visit(tree, 'code', (node: Code, index, parent) =>
    {
      if (!parent || index === undefined)
      {
        return;
      }
      targets.push({ node, index, parent: parent as { children: RootContent[] } });
    });

    if (targets.length === 0)
    {
      return;
    }

    const hasSourceCode = targets.some(
      ({ node }) =>
        node.lang?.trim().toLowerCase() !== 'mermaid' &&
        classifyFencedBlock(node.lang ?? '', node.value).kind === 'source-code'
    );
    const highlighter = hasSourceCode ? await getShikiHighlighter() : null;

    for (const target of targets)
    {
      const { node, index, parent } = target;
      let htmlValue: string;

      if (node.lang?.trim().toLowerCase() === 'mermaid')
      {
        htmlValue = `<figure class="diagram-card mermaid-card"><div class="mermaid-stage"><pre class="mermaid">${escapeHtml(node.value)}</pre></div></figure>`;
      }
      else
      {
        const classified = classifyFencedBlock(node.lang ?? '', node.value);

        if (classified.kind === 'source-code' && highlighter)
        {
          const highlighted = await highlightSourceCode(highlighter, classified.lang, node.value);
          const displayLang = escapeHtml(classified.lang || 'text');
          htmlValue = `<div class="code-block"><div class="code-header"><span class="code-lang">${displayLang}</span><button class="copy-btn" type="button" data-copy>Copy</button></div>${highlighted}</div>`;
        }
        else if (classified.kind === 'file-tree')
        {
          htmlValue = `<div class="file-tree"><pre>${escapeHtml(node.value)}</pre></div>`;
        }
        else if (classified.kind === 'ascii-diagram')
        {
          const resolvedId = resolveAsciiDiagramId(collectionId, node.value, diagramsDir);
          const svg = resolvedId ? loadDiagramSvg(collectionId, resolvedId, diagramsDir) : null;
          if (svg && resolvedId)
          {
            const title = (node.meta ?? '').trim() || loadDiagramTitle(collectionId, resolvedId, diagramsDir) || '';
            htmlValue = buildDiagramCardHtml(svg, title);
          }
          else
          {
            state.asciiPendingCount += 1;
            htmlValue = buildAsciiFallbackHtml(node.value);
          }
        }
        else
        {
          htmlValue = `<div class="terminal-block"><div class="terminal-head">OUTPUT / SHELL</div><pre>${escapeHtml(node.value)}</pre></div>`;
        }
      }

      parent.children.splice(index, 1, {
        type: 'html',
        value: htmlValue,
      });
    }
  };
}

function rehypeStripDangerousElements()
{
  const forbiddenTags = new Set(['script', 'iframe', 'style', 'html', 'head', 'body']);

  return (tree: HastRoot): void =>
  {
    visit(tree, (node, index, parent) =>
    {
      if (!parent || index === undefined)
      {
        return;
      }

      if (node.type === 'doctype')
      {
        (parent.children as ElementContent[]).splice(index, 1);
        return index;
      }

      if (node.type === 'element' && forbiddenTags.has(node.tagName.toLowerCase()))
      {
        (parent.children as ElementContent[]).splice(index, 1);
        return index;
      }

      if (node.type === 'raw' && typeof (node as { value?: unknown }).value === 'string')
      {
        const rawNode = node as unknown as { value: string };
        if (DANGEROUS_HTML_BLOCK_RE.test(rawNode.value) || /<(?:script|iframe|style)\b/i.test(rawNode.value))
        {
          const cleaned = sanitizeMarkdownRawHtml(rawNode.value);
          if (cleaned.length === 0)
          {
            (parent.children as ElementContent[]).splice(index, 1);
            return index;
          }
          rawNode.value = cleaned;
        }
      }
    });
  };
}

function isTableWrapElement(node: unknown): boolean
{
  if (!node || typeof node !== 'object')
  {
    return false;
  }

  const el = node as Partial<Element>;
  if (el.type !== 'element' || el.tagName?.toLowerCase() !== 'div')
  {
    return false;
  }

  const className: unknown = el.properties?.className;
  if (Array.isArray(className))
  {
    return className.some((cls) => String(cls) === 'table-wrap');
  }
  if (typeof className === 'string')
  {
    return className.split(/\s+/).includes('table-wrap');
  }

  return false;
}

function rehypeWrapTables()
{
  return (tree: HastRoot): void =>
  {
    visit(tree, 'element', (node: Element, index, parent) =>
    {
      if (!parent || index === undefined)
      {
        return;
      }

      if (node.tagName.toLowerCase() !== 'table')
      {
        return;
      }

      if (isTableWrapElement(parent))
      {
        return;
      }

      const wrapper: Element = {
        type: 'element',
        tagName: 'div',
        properties: { className: ['table-wrap'] },
        children: [node],
      };

      (parent.children as ElementContent[]).splice(index, 1, wrapper);
      return index + 1;
    });
  };
}

function rehypeCanonicalStructure(
  fallbackTitle: string,
  state: {
    title: string;
    headings: TocHeading[];
    plainText: string;
  }
)
{
  return (tree: HastRoot): void =>
  {
    let h1Count = 0;
    const usedIds = new Set<string>();
    let headingCounter = 0;

    visit(tree, 'element', (node: Element) =>
    {
      const tag = node.tagName.toLowerCase();

      if (tag === 'h1')
      {
        h1Count += 1;
        if (h1Count === 1)
        {
          const h1Text = hastToString(node).replace(/\s+/g, ' ').trim();
          if (h1Text.length > 0 && state.title.length === 0)
          {
            state.title = h1Text;
          }
        }
        else
        {
          node.tagName = 'h2';
        }
      }

      if (node.tagName.toLowerCase() === 'h2' || node.tagName.toLowerCase() === 'h3')
      {
        headingCounter += 1;
        const level: 2 | 3 = node.tagName.toLowerCase() === 'h2' ? 2 : 3;
        const text = hastToString(node).replace(/\s+/g, ' ').trim();
        const existingId = typeof node.properties?.id === 'string' ? node.properties.id.trim() : '';
        const baseId = existingId.length > 0 ? existingId : slugifyHeadingId(text, headingCounter);

        let uniqueId = baseId;
        let suffix = 2;
        while (usedIds.has(uniqueId))
        {
          uniqueId = `${baseId}-${suffix}`;
          suffix += 1;
        }
        usedIds.add(uniqueId);

        node.properties = {
          ...(node.properties ?? {}),
          id: uniqueId,
        };

        if (text.length > 0)
        {
          state.headings.push({
            level,
            id: uniqueId,
            text,
          });
        }
      }
    });

    if (state.title.length === 0)
    {
      state.title = fallbackTitle;
    }

    if (h1Count === 0)
    {
      const h1TextNode: HastText = { type: 'text', value: state.title };
      const h1Element: Element = {
        type: 'element',
        tagName: 'h1',
        properties: {},
        children: [h1TextNode],
      };
      tree.children.unshift(h1Element);
    }

    state.plainText = hastToString(tree).replace(/\s+/g, ' ').trim();

    const wrapper: Element = {
      type: 'element',
      tagName: 'div',
      properties: {
        className: ['canonical-article'],
        'data-pagefind-body': '',
      },
      children: tree.children as ElementContent[],
    };

    tree.children = [wrapper];
  };
}

/**
 * Compiles normalized Markdown into Canonical HTML via `unified` + `remark` + `rehype` + `shiki` + `rehype-katex`.
 */
export async function compileMarkdown(
  markdown: string,
  options: CompileMarkdownOptions
): Promise<CompiledDocOutput>
{
  const fallbackTitle = options.normalizedTitle?.trim() || titleFromFilename(options.filename);
  const state = {
    asciiPendingCount: 0,
    title: options.normalizedTitle?.trim() || '',
    headings: [] as TocHeading[],
    plainText: '',
  };

  const processor = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkMath)
    .use(remarkDirective)
    .use(remarkStripDangerousHtml)
    .use(remarkObsidianLinks, options.collectionId, options.docLookupMap)
    .use(remarkObsidianCallouts)
    .use(remarkDiagramDirectives, options.collectionId, options.diagramsDir, state)
    .use(remarkFencedBlocks, options.collectionId, options.diagramsDir, state)
    .use(remarkRehype, { allowDangerousHtml: true })
    .use(rehypeStripDangerousElements)
    .use(rehypeKatex)
    .use(rehypeCanonicalStructure, fallbackTitle, state)
    .use(rehypeWrapTables)
    .use(rehypeStringify, { allowDangerousHtml: true });

  const file = await processor.process(markdown);
  const canonicalHtml = String(file);
  const searchAscii = normalizeVietnameseSearchText(state.plainText || state.title);

  return {
    canonicalHtml,
    headings: state.headings,
    plainText: state.plainText,
    searchAscii,
    asciiPendingCount: state.asciiPendingCount,
    title: state.title,
  };
}

function extractHtmlBodyFragment(rawHtml: string): string
{
  const bodyMatch = /<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(rawHtml);
  const body = bodyMatch ? bodyMatch[1] : rawHtml;

  return body
    .replace(/<!doctype\b[^>]*>/gi, '')
    .replace(/<\/?(?:html|head|body)\b[^>]*>/gi, '')
    .replace(/<head\b[^>]*>[\s\S]*?<\/head>/gi, '')
    .replace(/<(script|iframe|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<\/?(?:script|iframe|style)\b[^>]*>/gi, '')
    .trim();
}

function extractHtmlHeadingsAndNormalizeH1(
  bodyHtml: string,
  title: string
): { html: string; headings: TocHeading[] }
{
  let h1Seen = 0;
  let headingCounter = 0;
  const usedIds = new Set<string>();
  const headings: TocHeading[] = [];

  const updatedHtml = bodyHtml.replace(
    /<(h[123])(\b[^>]*)>([\s\S]*?)<\/\1>/gi,
    (_full, rawTag: string, rawAttrs: string, inner: string) =>
    {
      let tag = rawTag.toLowerCase();
      if (tag === 'h1')
      {
        h1Seen += 1;
        if (h1Seen > 1)
        {
          tag = 'h2';
        }
        else
        {
          return `<h1${rawAttrs}>${inner}</h1>`;
        }
      }

      headingCounter += 1;
      const text = stripTags(inner);
      const idMatch = /\bid\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(rawAttrs);
      const existingId = (idMatch?.[1] ?? idMatch?.[2] ?? '').trim();
      const baseId = existingId.length > 0 ? existingId : slugifyHeadingId(text, headingCounter);

      let uniqueId = baseId;
      let suffix = 2;
      while (usedIds.has(uniqueId))
      {
        uniqueId = `${baseId}-${suffix}`;
        suffix += 1;
      }
      usedIds.add(uniqueId);

      const attrsWithoutId = rawAttrs.replace(/\s+\bid\s*=\s*(?:"[^"]*"|'[^']*')/gi, '');
      if (text.length > 0)
      {
        headings.push({
          level: tag === 'h2' ? 2 : 3,
          id: uniqueId,
          text,
        });
      }

      return `<${tag}${attrsWithoutId} id="${escapeHtml(uniqueId)}">${inner}</${tag}>`;
    }
  );

  const finalBody = h1Seen === 0
    ? `<h1>${escapeHtml(title)}</h1>\n${updatedHtml}`
    : updatedHtml;

  return {
    html: finalBody,
    headings,
  };
}

function extractPlainTextFromHtml(rawHtml: string): string
{
  const withoutHidden = rawHtml
    .replace(/<head\b[^>]*>[\s\S]*?<\/head>/gi, ' ')
    .replace(/<(script|style|svg)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ');

  return stripTags(withoutHidden);
}

/**
 * Compiles an HTML source file into either `'standalone'` (when interactive `<script>` is present)
 * or `'article'` (semantic HTML wrapped in `.canonical-article` with forbidden tags stripped).
 */
export function compileHtmlSource(
  rawHtml: string,
  filename: string,
  defaultTag: string
): CompiledHtmlOutput
{
  const titleMatch = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(rawHtml);
  const h1Match = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(rawHtml);
  const extractedTitle = stripTags(h1Match?.[1] ?? titleMatch?.[1] ?? '');
  const title = extractedTitle.length > 0 ? extractedTitle : titleFromFilename(filename);

  const hasScript = /<script\b/i.test(rawHtml);
  const plainText = extractPlainTextFromHtml(rawHtml);
  const searchAscii = normalizeVietnameseSearchText(plainText || title);

  if (hasScript)
  {
    const { headings } = extractHtmlHeadingsAndNormalizeH1(
      /<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(rawHtml)?.[1] ?? rawHtml,
      title
    );

    return {
      mode: 'standalone',
      title,
      tag: defaultTag,
      canonicalHtml: rawHtml,
      headings,
      plainText,
      searchAscii,
    };
  }

  const fragment = extractHtmlBodyFragment(rawHtml);
  const normalized = extractHtmlHeadingsAndNormalizeH1(fragment, title);
  const canonicalHtml = `<div class="canonical-article" data-pagefind-body>\n${normalized.html}\n</div>`;

  return {
    mode: 'article',
    title,
    tag: defaultTag,
    canonicalHtml,
    headings: normalized.headings,
    plainText,
    searchAscii,
  };
}

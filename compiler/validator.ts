import { validateSvgViewBox } from './diagrams.js';
import {
  type CollectionPayload,
  CollectionPayloadSchema,
  type DocPayload,
  DocPayloadSchema,
} from './schemas.js';

export interface ValidationIssue
{
  severity: 'error' | 'warning';
  code: string;
  message: string;
  docId?: string;
  collectionId?: string;
}

export interface ValidationReport
{
  ok: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  totalCollections: number;
  totalDocs: number;
}

export interface ValidateOptions
{
  strict?: boolean;
}

const FORBIDDEN_ARTICLE_TAG_RE = /<!doctype\b|<\/?(?:html|head|body|script|iframe|style)\b/i;
const WIKILINK_RE = /\[\[[^\]\n]+\]\]/;
const YAML_FRONTMATTER_LEAK_RE = /^(?:<div[^>]*>\s*)?(?:<p>\s*)?---\s*(?:\n|<br\s*\/?>)\s*(?:tags|aliases|title|date)\s*:/i;

function stripCodeAndPreBlocks(html: string): string
{
  return html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<pre\b[\s\S]*?<\/pre>/gi, '')
    .replace(/<code\b[\s\S]*?<\/code>/gi, '');
}

/**
 * Strips `<span class="katex"...>...</span>` subtrees with balanced span nesting
 * so KaTeX internal stretchy-delimiter `<svg viewBox="0 0 400000 ...">` glyphs
 * are not confused with article diagram SVGs.
 */
function stripKatexSubtrees(html: string): string
{
  const katexOpenRe = /<span\b[^>]*\bclass\s*=\s*(?:"[^"]*\bkatex\b[^"]*"|'[^']*\bkatex\b[^']*')[^>]*>/gi;
  let result = '';
  let cursor = 0;

  while (cursor < html.length)
  {
    katexOpenRe.lastIndex = cursor;
    const match = katexOpenRe.exec(html);
    if (!match)
    {
      result += html.slice(cursor);
      break;
    }

    const start = match.index;
    result += html.slice(cursor, start);

    let depth = 1;
    let pos = start + match[0].length;
    const spanTagRe = /<\/?span\b[^>]*>/gi;
    spanTagRe.lastIndex = pos;

    while (depth > 0)
    {
      const nextSpan = spanTagRe.exec(html);
      if (!nextSpan)
      {
        pos = html.length;
        break;
      }

      if (nextSpan[0].startsWith('</'))
      {
        depth -= 1;
      }
      else if (!nextSpan[0].endsWith('/>'))
      {
        depth += 1;
      }
      pos = nextSpan.index + nextSpan[0].length;
    }

    cursor = pos;
  }

  return result;
}

function extractInvalidSvgErrors(htmlOutsideCode: string): string[]
{
  const withoutKatex = stripKatexSubtrees(htmlOutsideCode);
  const svgOpenTagRe = /<svg\b[^>]*>/gi;
  const errors: string[] = [];

  for (const match of withoutKatex.matchAll(svgOpenTagRe))
  {
    const validation = validateSvgViewBox(match[0]);
    if (!validation.ok)
    {
      errors.push(validation.error ?? 'Invalid SVG viewBox');
    }
  }

  return errors;
}

function extractBrokenInternalHrefs(
  htmlOutsideCode: string,
  validDocRoutes: Set<string>,
  validCollectionIds: Set<string>
): string[]
{
  const hrefRe = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
  const broken: string[] = [];

  for (const match of htmlOutsideCode.matchAll(hrefRe))
  {
    const rawHref = (match[1] ?? match[2] ?? '').trim();
    if (
      rawHref.length === 0 ||
      rawHref.startsWith('#') ||
      rawHref.startsWith('//') ||
      /^(?:https?:\/\/|mailto:|tel:|data:)/i.test(rawHref)
    )
    {
      continue;
    }

    if (!rawHref.startsWith('/'))
    {
      broken.push(rawHref);
      continue;
    }

    const cleanPath = rawHref.split('#')[0].split('?')[0];
    if (
      cleanPath === '/' ||
      cleanPath.startsWith('/api/') ||
      cleanPath.startsWith('/assets/') ||
      cleanPath.startsWith('/images/')
    )
    {
      continue;
    }

    if (validDocRoutes.has(cleanPath))
    {
      continue;
    }

    const colOnlyMatch = /^\/([a-z0-9_]+)\/?$/i.exec(cleanPath);
    if (colOnlyMatch && validCollectionIds.has(colOnlyMatch[1]))
    {
      continue;
    }

    broken.push(rawHref);
  }

  return broken;
}

/**
 * Validates compiled collections and documents against the Canonical HTML & Zod contract.
 */
export function validateCompiledBatch(
  collections: CollectionPayload[],
  docs: DocPayload[],
  options: ValidateOptions = {}
): ValidationReport
{
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];

  const validCollectionIds = new Set<string>();
  for (const collection of collections)
  {
    const parsed = CollectionPayloadSchema.safeParse(collection);
    if (!parsed.success)
    {
      errors.push({
        severity: 'error',
        code: 'COLLECTION_SCHEMA_INVALID',
        collectionId: collection?.id,
        message: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
      });
      continue;
    }

    if (validCollectionIds.has(parsed.data.id))
    {
      errors.push({
        severity: 'error',
        code: 'DUPLICATE_COLLECTION_ID',
        collectionId: parsed.data.id,
        message: `Duplicate collection id "${parsed.data.id}"`,
      });
    }
    validCollectionIds.add(parsed.data.id);
  }

  const seenDocIds = new Set<string>();
  const validDocRoutes = new Set<string>();

  for (const doc of docs)
  {
    if (doc && typeof doc.collectionId === 'string' && typeof doc.slug === 'string')
    {
      if (doc.mode === 'standalone')
      {
        validDocRoutes.add(`/standalone/${doc.collectionId}/${doc.slug}`);
      }
      else
      {
        validDocRoutes.add(`/${doc.collectionId}/${doc.slug}/`);
      }
    }
  }

  for (const doc of docs)
  {
    const parsed = DocPayloadSchema.safeParse(doc);
    if (!parsed.success)
    {
      errors.push({
        severity: 'error',
        code: 'DOC_SCHEMA_INVALID',
        docId: doc?.id,
        collectionId: doc?.collectionId,
        message: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
      });
      continue;
    }

    const validDoc = parsed.data;
    if (seenDocIds.has(validDoc.id))
    {
      errors.push({
        severity: 'error',
        code: 'DUPLICATE_DOC_ID',
        docId: validDoc.id,
        collectionId: validDoc.collectionId,
        message: `Duplicate doc id "${validDoc.id}"`,
      });
    }
    seenDocIds.add(validDoc.id);

    if (validDoc.mode === 'article')
    {
      if (FORBIDDEN_ARTICLE_TAG_RE.test(validDoc.canonicalHtml))
      {
        errors.push({
          severity: 'error',
          code: 'FORBIDDEN_HTML_TAG',
          docId: validDoc.id,
          collectionId: validDoc.collectionId,
          message: 'canonicalHtml contains forbidden document/script/iframe/style tags for mode="article"',
        });
      }

      const outsideCode = stripCodeAndPreBlocks(validDoc.canonicalHtml);

      if (YAML_FRONTMATTER_LEAK_RE.test(outsideCode.trimStart()))
      {
        errors.push({
          severity: 'error',
          code: 'LEAKED_YAML_FRONTMATTER',
          docId: validDoc.id,
          collectionId: validDoc.collectionId,
          message: 'Leaked Obsidian YAML frontmatter detected in canonicalHtml',
        });
      }

      if (WIKILINK_RE.test(outsideCode))
      {
        errors.push({
          severity: 'error',
          code: 'LEAKED_WIKILINK',
          docId: validDoc.id,
          collectionId: validDoc.collectionId,
          message: 'Unresolved Obsidian [[wikilink]] syntax detected outside <code>/<pre>',
        });
      }

      const svgErrors = extractInvalidSvgErrors(outsideCode);
      for (const svgErr of svgErrors)
      {
        errors.push({
          severity: 'error',
          code: 'SVG_VIEWBOX_INVALID',
          docId: validDoc.id,
          collectionId: validDoc.collectionId,
          message: svgErr,
        });
      }

      const brokenHrefs = extractBrokenInternalHrefs(
        outsideCode,
        validDocRoutes,
        validCollectionIds
      );
      for (const href of brokenHrefs)
      {
        errors.push({
          severity: 'error',
          code: 'BROKEN_INTERNAL_LINK',
          docId: validDoc.id,
          collectionId: validDoc.collectionId,
          message: `Broken internal href "${href}" does not match any compiled doc`,
        });
      }
    }

    if (validDoc.brokenFenceCount > 0)
    {
      const issue: ValidationIssue = {
        severity: options.strict ? 'error' : 'warning',
        code: 'BROKEN_FENCE',
        docId: validDoc.id,
        collectionId: validDoc.collectionId,
        message: `Document has ${validDoc.brokenFenceCount} broken fence(s) or "## include" heading(s)`,
      };
      if (options.strict)
      {
        errors.push(issue);
      }
      else
      {
        warnings.push(issue);
      }
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    totalCollections: collections.length,
    totalDocs: docs.length,
  };
}

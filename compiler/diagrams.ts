import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface SvgValidationResult
{
  ok: boolean;
  width?: number;
  error?: string;
}

interface SubstringRule
{
  match?: string;
  contains?: string[];
  diagramId: string;
  title?: string;
}

interface DiagramMapConfig
{
  hashes?: Record<string, string>;
  substrings?: SubstringRule[];
  titles?: Record<string, string>;
  [key: string]: unknown;
}

const SVG_OPEN_TAG_RE = /<svg\b([^>]*)>/i;
const VIEWBOX_ATTR_RE = /\bviewBox\s*=\s*(?:"([^"]*)"|'([^']*)')/i;
const SAFE_SEGMENT_RE = /^[a-z0-9_\-]+$/i;

function resolveDiagramsRoot(baseDir?: string): string
{
  return baseDir ? path.resolve(baseDir) : path.resolve(process.cwd(), 'diagrams');
}

function isSafeSegment(segment: string): boolean
{
  return SAFE_SEGMENT_RE.test(segment) && !segment.includes('..');
}

function readDiagramMap(collectionId: string, baseDir?: string): DiagramMapConfig | null
{
  if (!isSafeSegment(collectionId))
  {
    return null;
  }

  const mapPath = path.join(resolveDiagramsRoot(baseDir), collectionId, 'map.json');
  if (!fs.existsSync(mapPath))
  {
    return null;
  }

  try
  {
    const raw = fs.readFileSync(mapPath, 'utf-8');
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
    {
      return null;
    }
    return parsed as DiagramMapConfig;
  }
  catch
  {
    return null;
  }
}

/**
 * Validates that an inline SVG contains a `<svg>` root element with `viewBox="0 0 W H"`
 * where `W <= 420` (Mobile-First 360px zero-overflow contract).
 */
export function validateSvgViewBox(svgContent: string): SvgValidationResult
{
  const tagMatch = SVG_OPEN_TAG_RE.exec(svgContent);
  if (!tagMatch)
  {
    return {
      ok: false,
      error: 'Missing <svg> root element',
    };
  }

  const attrs = tagMatch[1] ?? '';
  const viewBoxMatch = VIEWBOX_ATTR_RE.exec(attrs);
  if (!viewBoxMatch)
  {
    return {
      ok: false,
      error: 'Missing viewBox attribute on <svg>',
    };
  }

  const rawViewBox = (viewBoxMatch[1] ?? viewBoxMatch[2] ?? '').trim();
  const parts = rawViewBox.split(/[\s,]+/).filter((part) => part.length > 0);
  if (parts.length !== 4)
  {
    return {
      ok: false,
      error: `Invalid viewBox format "${rawViewBox}" (expected "0 0 W H")`,
    };
  }

  const [minX, minY, width, height] = parts.map((part) => Number.parseFloat(part));
  if (
    !Number.isFinite(minX) ||
    !Number.isFinite(minY) ||
    !Number.isFinite(width) ||
    !Number.isFinite(height)
  )
  {
    return {
      ok: false,
      error: `Non-numeric viewBox values "${rawViewBox}"`,
    };
  }

  if (minX !== 0 || minY !== 0)
  {
    return {
      ok: false,
      width,
      error: `viewBox origin must be "0 0", got "${minX} ${minY}"`,
    };
  }

  if (width <= 0 || height <= 0)
  {
    return {
      ok: false,
      width,
      error: `viewBox dimensions must be positive, got "${width} ${height}"`,
    };
  }

  if (width > 420)
  {
    return {
      ok: false,
      width,
      error: `SVG viewBox width ${width} exceeds mobile-first limit of 420`,
    };
  }

  return {
    ok: true,
    width,
  };
}

/**
 * Loads `diagrams/<collectionId>/<diagramId>.svg`, validates its `viewBox` (`W <= 420`),
 * and returns the `<svg>...</svg>` markup or `null` if missing/invalid.
 */
export function loadDiagramSvg(
  collectionId: string,
  diagramId: string,
  baseDir?: string
): string | null
{
  if (!isSafeSegment(collectionId) || !isSafeSegment(diagramId))
  {
    return null;
  }

  const svgPath = path.join(resolveDiagramsRoot(baseDir), collectionId, `${diagramId}.svg`);
  if (!fs.existsSync(svgPath))
  {
    return null;
  }

  let raw: string;
  try
  {
    raw = fs.readFileSync(svgPath, 'utf-8');
  }
  catch
  {
    return null;
  }

  const svgMatch = /<svg\b[\s\S]*<\/svg>/i.exec(raw);
  const svgContent = (svgMatch ? svgMatch[0] : raw).trim();
  const validation = validateSvgViewBox(svgContent);
  if (!validation.ok)
  {
    return null;
  }

  return svgContent;
}

/**
 * Resolves a raw ASCII diagram block against `diagrams/<collectionId>/map.json`
 * using the SHA-256 of normalized trimmed content or configured substring markers.
 */
export function resolveAsciiDiagramId(
  collectionId: string,
  rawAsciiContent: string,
  baseDir?: string
): string | null
{
  const map = readDiagramMap(collectionId, baseDir);
  if (!map)
  {
    return null;
  }

  const normalized = rawAsciiContent.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (normalized.length === 0)
  {
    return null;
  }

  const hash = createHash('sha256').update(normalized).digest('hex');

  if (map.hashes && typeof map.hashes === 'object')
  {
    const mapped = map.hashes[hash];
    if (typeof mapped === 'string' && isSafeSegment(mapped))
    {
      return mapped;
    }
  }

  const flatMapped = map[hash];
  if (typeof flatMapped === 'string' && isSafeSegment(flatMapped))
  {
    return flatMapped;
  }

  if (Array.isArray(map.substrings))
  {
    for (const rule of map.substrings)
    {
      if (typeof rule !== 'object' || rule === null || typeof rule.diagramId !== 'string')
      {
        continue;
      }

      if (!isSafeSegment(rule.diagramId))
      {
        continue;
      }

      if (typeof rule.match === 'string' && rule.match.length > 0 && normalized.includes(rule.match))
      {
        return rule.diagramId;
      }

      if (
        Array.isArray(rule.contains) &&
        rule.contains.length > 0 &&
        rule.contains.every((marker) => typeof marker === 'string' && marker.length > 0 && normalized.includes(marker))
      )
      {
        return rule.diagramId;
      }
    }
  }

  return null;
}

/**
 * Optional caption lookup from `diagrams/<collectionId>/map.json` for auto-replaced ASCII diagrams.
 */
export function loadDiagramTitle(
  collectionId: string,
  diagramId: string,
  baseDir?: string
): string | null
{
  const map = readDiagramMap(collectionId, baseDir);
  if (!map)
  {
    return null;
  }

  if (map.titles && typeof map.titles === 'object')
  {
    const title = map.titles[diagramId];
    if (typeof title === 'string' && title.trim().length > 0)
    {
      return title.trim();
    }
  }

  if (Array.isArray(map.substrings))
  {
    for (const rule of map.substrings)
    {
      if (rule && rule.diagramId === diagramId && typeof rule.title === 'string' && rule.title.trim().length > 0)
      {
        return rule.title.trim();
      }
    }
  }

  return null;
}

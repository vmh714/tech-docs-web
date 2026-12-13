import type { Client } from '@libsql/client';
import type { APIRoute } from 'astro';
import { getDbClient } from '../../../../db/client.js';
import { runMigrations } from '../../../../db/migrate.js';
import { getDocBySlug } from '../../../../db/repository.js';

export const prerender = false;

let migrationPromise: Promise<void> | null = null;
let migratedClient: Client | null = null;

async function ensureMigrated(client: Client): Promise<void>
{
  if (!migrationPromise || migratedClient !== client)
  {
    migratedClient = client;
    migrationPromise = runMigrations(client).catch((err: unknown) =>
    {
      migrationPromise = null;
      migratedClient = null;
      throw err;
    });
  }

  await migrationPromise;
}

function escapeHtml(value: string): string
{
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function buildStandaloneOverlay(collectionId: string, collectionTag: string): string
{
  const safeCol = encodeURIComponent(collectionId);
  const safeLabel = escapeHtml(collectionTag.trim().length > 0 ? collectionTag : collectionId);

  return [
    '<style id="techdocs-standalone-style">',
    '#techdocs-standalone-bar {',
    '  position: sticky;',
    '  top: 0;',
    '  z-index: 2147483000;',
    '  display: flex;',
    '  align-items: center;',
    '  gap: 10px;',
    '  flex-wrap: wrap;',
    '  padding: 8px 14px;',
    '  font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;',
    '  font-size: 13px;',
    '  line-height: 1.4;',
    '  background: rgba(247, 244, 236, 0.92);',
    '  color: #1f242c;',
    '  border-bottom: 1px solid rgba(31, 36, 44, 0.14);',
    '  backdrop-filter: blur(8px);',
    '  -webkit-backdrop-filter: blur(8px);',
    '}',
    'html[data-theme="light"] #techdocs-standalone-bar {',
    '  background: rgba(252, 252, 253, 0.92);',
    '  color: #181a1f;',
    '  border-bottom-color: rgba(24, 26, 31, 0.12);',
    '}',
    'html[data-theme="charcoal"] #techdocs-standalone-bar {',
    '  background: rgba(20, 22, 26, 0.92);',
    '  color: #e4e8ee;',
    '  border-bottom-color: rgba(255, 255, 255, 0.14);',
    '}',
    'html[data-theme="navy"] #techdocs-standalone-bar {',
    '  background: rgba(21, 27, 38, 0.92);',
    '  color: #e5ebf5;',
    '  border-bottom-color: rgba(255, 255, 255, 0.14);',
    '}',
    '#techdocs-standalone-bar a {',
    '  color: inherit;',
    '  text-decoration: none;',
    '  font-weight: 600;',
    '  padding: 3px 8px;',
    '  border-radius: 6px;',
    '  border: 1px solid currentColor;',
    '  border-color: color-mix(in srgb, currentColor 22%, transparent);',
    '}',
    '#techdocs-standalone-bar a:hover {',
    '  opacity: 0.85;',
    '}',
    '#techdocs-standalone-bar .td-sep {',
    '  opacity: 0.45;',
    '}',
    '</style>',
    '<nav id="techdocs-standalone-bar" aria-label="Điều hướng TechDocs">',
    '  <a href="/">← Thư viện chính</a>',
    '  <span class="td-sep" aria-hidden="true">/</span>',
    `  <a href="/${safeCol}/">${safeLabel}</a>`,
    '</nav>',
    '<script>',
    '(function ()',
    '{',
    '  try',
    '  {',
    "    var theme = localStorage.getItem('techdocs_theme') || 'paper';",
    "    var allowed = ['paper', 'light', 'charcoal', 'navy'];",
    '    if (allowed.indexOf(theme) === -1)',
    '    {',
    "      theme = 'paper';",
    '    }',
    "    document.documentElement.setAttribute('data-theme', theme);",
    '  }',
    '  catch (_err)',
    '  {',
    "    document.documentElement.setAttribute('data-theme', 'paper');",
    '  }',
    '})();',
    '</script>',
  ].join('\n');
}

function injectIntoStandaloneHtml(html: string, overlay: string): string
{
  const bodyMatch = /<body\b[^>]*>/i.exec(html);
  if (bodyMatch && bodyMatch.index !== undefined)
  {
    const insertAt = bodyMatch.index + bodyMatch[0].length;
    return `${html.slice(0, insertAt)}\n${overlay}\n${html.slice(insertAt)}`;
  }

  return `${overlay}\n${html}`;
}

export const GET: APIRoute = async ({ params }) =>
{
  const col = params.collection?.trim() ?? '';
  const slug = params.slug?.trim() ?? '';

  if (col.length === 0 || slug.length === 0)
  {
    return new Response('Not Found', {
      status: 404,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    });
  }

  const client = getDbClient();
  await ensureMigrated(client);

  const doc = await getDocBySlug(client, col, slug);
  if (!doc || doc.mode !== 'standalone')
  {
    return new Response('Not Found', {
      status: 404,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    });
  }

  const overlay = buildStandaloneOverlay(doc.collectionId, doc.tag);
  const body = injectIntoStandaloneHtml(doc.canonicalHtml, overlay);

  return new Response(body, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, s-maxage=30, stale-while-revalidate=300',
    },
  });
};

// biome-ignore lint/suspicious/noMisleadingCharacterClass: strip NFD combining diacritics
const COMBINING_DIACRITICS_REGEX = /[\u0300-\u036f]/g;
const SEARCH_TOKEN_REGEX = /[\p{L}\p{N}]+/gu;

/**
 * Normalizes Vietnamese text into ASCII-folded lowercase for deterministic FTS5 indexing and querying.
 */
export function normalizeVietnameseSearchText(input: string): string
{
  return input
    .normalize('NFC')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .normalize('NFD')
    .replace(COMBINING_DIACRITICS_REGEX, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Extracts clean alphanumeric/Unicode word tokens from a raw query string.
 */
export function extractSearchTokens(rawQuery: string): string[]
{
  const normalized = rawQuery.normalize('NFC');
  const matches = normalized.match(SEARCH_TOKEN_REGEX);
  if (!matches)
  {
    return [];
  }

  return matches.filter((token) => token.length > 0);
}

/**
 * Sanitizes an arbitrary user search query into a safe SQLite FTS5 MATCH expression.
 * Strips FTS5 syntax operators (*, ", (, ), -, :, +, &, [, ], ^) and quotes tokens
 * so reserved keywords (AND, OR, NOT, NEAR) or symbols like C++ / &[u8] never throw syntax errors.
 */
export function sanitizeFtsQuery(rawQuery: string): string
{
  const tokens = extractSearchTokens(rawQuery);
  if (tokens.length === 0)
  {
    return '';
  }

  return tokens.map((token) => `"${token}"*`).join(' ');
}

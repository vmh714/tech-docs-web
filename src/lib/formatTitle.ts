/**
 * Strips inline Markdown backticks from titles/headings for clean plain-text UI display.
 */
export function cleanDisplayTitle(raw: string): string
{
  return raw.replace(/`([^`]+)`/g, '$1').trim();
}

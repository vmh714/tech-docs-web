import { createHash, timingSafeEqual } from 'node:crypto';

export type BearerAuthResult =
  | { ok: true }
  | { ok: false; status: 401 | 503; error: string };

function readImportMetaSyncApiKey(): string | undefined
{
  const meta = import.meta as unknown as {
    env?: {
      SYNC_API_KEY?: unknown;
    };
  };
  const value = meta.env?.SYNC_API_KEY;
  return typeof value === 'string' ? value : undefined;
}

/**
 * Verifies an incoming Authorization: Bearer <token> header against SYNC_API_KEY
 * using fixed-length SHA-256 digests and crypto.timingSafeEqual.
 */
export function verifySyncBearerToken(
  request: Request,
  expectedKey?: string,
): BearerAuthResult
{
  const rawExpected =
    expectedKey ?? process.env.SYNC_API_KEY ?? readImportMetaSyncApiKey();
  const configuredKey = typeof rawExpected === 'string' ? rawExpected.trim() : '';

  if (configuredKey.length === 0)
  {
    return {
      ok: false,
      status: 503,
      error: 'SYNC_API_KEY is not configured on server',
    };
  }

  const authHeader = request.headers.get('authorization');
  if (!authHeader)
  {
    return {
      ok: false,
      status: 401,
      error: 'Unauthorized',
    };
  }

  const match = /^bearer\s+(.+)$/i.exec(authHeader.trim());
  if (!match)
  {
    return {
      ok: false,
      status: 401,
      error: 'Unauthorized',
    };
  }

  const presentedToken = match[1].trim();
  if (presentedToken.length === 0)
  {
    return {
      ok: false,
      status: 401,
      error: 'Unauthorized',
    };
  }

  const presentedDigest = createHash('sha256').update(presentedToken, 'utf8').digest();
  const expectedDigest = createHash('sha256').update(configuredKey, 'utf8').digest();

  if (!timingSafeEqual(presentedDigest, expectedDigest))
  {
    return {
      ok: false,
      status: 401,
      error: 'Unauthorized',
    };
  }

  return { ok: true };
}

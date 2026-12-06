import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

const MAX_URL_LENGTH = 2048;
const BLOCKED_HOST_SUFFIXES = ['.local', '.internal', '.localhost', '.lan'];

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split('.').map((part) => Number(part));
  if (
    parts.length !== 4 ||
    parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)
  ) {
    return true;
  }
  const [a, b] = parts;
  if (a === 10) return true;
  if (a === 127) return true;
  if (a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateIpv6(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (normalized === '::1') return true;
  if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true;
  if (normalized.startsWith('fe80')) return true;
  if (normalized.startsWith('::ffff:')) {
    return isPrivateIpv4(normalized.slice('::ffff:'.length));
  }
  return false;
}

export function isBlockedIpAddress(ip: string): boolean {
  const version = isIP(ip);
  if (version === 4) return isPrivateIpv4(ip);
  if (version === 6) return isPrivateIpv6(ip);
  return true;
}

/** Parse an https URL that is not a literal IP / localhost-style host. */
export function parseHttpsPublicHostname(
  raw: string | null | undefined,
): URL | null {
  if (!raw || raw.length > MAX_URL_LENGTH) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;
  if (url.username || url.password) return null;
  const host = url.hostname.toLowerCase();
  if (!host || host === 'localhost') return null;
  if (BLOCKED_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))) {
    return null;
  }
  if (isIP(host)) return null;
  if (!host.includes('.')) return null;
  return url;
}

/**
 * Validate URL + DNS: reject private/link-local/loopback resolutions.
 */
export async function assertSafePublicHttpsUrl(
  raw: string,
): Promise<{ ok: true; url: URL } | { ok: false; reason: string }> {
  const url = parseHttpsPublicHostname(raw);
  if (!url) return { ok: false, reason: 'invalid_url' };

  try {
    const records = await lookup(url.hostname, { all: true, verbatim: true });
    if (!records.length) return { ok: false, reason: 'dns_empty' };
    for (const record of records) {
      if (isBlockedIpAddress(record.address)) {
        return { ok: false, reason: 'private_ip' };
      }
    }
  } catch {
    return { ok: false, reason: 'dns_failed' };
  }

  return { ok: true, url };
}

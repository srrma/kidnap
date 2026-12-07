/**
 * URL handling. Two rules drive everything here:
 *
 * 1. The query string is never stripped. CDN and API media URLs carry
 *    time-limited tokens in the query, and a "cleaned" URL that answers 403 is
 *    worse than an ugly one that works.
 * 2. Host matching is label aware. `endsWith('twitter.com')` also matches
 *    `eviltwitter.com`, which is how a detector ends up trusting a stranger.
 */

/** A response header, as the webRequest API reports it. */
export interface HttpHeader {
  name: string;
  value?: string;
}

/** Identity key for dedupe: the URL minus its fragment, nothing else. */
export function canonical(url: string): string {
  try {
    const parsed = new URL(url);
    parsed.hash = '';
    return parsed.href;
  } catch {
    return url;
  }
}

export function parse(url: string): URL | null {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

function hostOf(url: string): string | null {
  return parse(url)?.hostname.toLowerCase() ?? null;
}

/** The host without a leading "www.", for display and for filename templates. */
export function displayHost(url: string): string {
  const host = hostOf(url);
  if (!host) return 'unknown';
  return host.replace(/^www\./, '');
}

/**
 * A host pattern match on label boundaries.
 *
 * A pattern of "example.com" matches example.com and any subdomain. A pattern
 * starting with "*." matches subdomains only, which is what an API host
 * usually wants.
 */
export function hostMatches(host: string, pattern: string): boolean {
  const h = host.toLowerCase();
  const p = pattern.toLowerCase();
  if (p.startsWith('*.')) {
    const base = p.slice(2);
    return h.endsWith(`.${base}`) && h.length > base.length + 1;
  }
  return h === p || h.endsWith(`.${p}`);
}

export function hostMatchesAny(host: string, patterns: readonly string[]): boolean {
  return patterns.some((pattern) => hostMatches(host, pattern));
}

const pathCache = new Map<string, RegExp>();

/**
 * A path prefix match on a real boundary.
 *
 * "/i/api" must match "/i/api/graphql" but not "/i/apifoo", so a prefix ending
 * in a word character gains an implied slash. A prefix that already ends in a
 * separator, such as "/xrpc/app.bsky.feed." or "/v1/", matches literally.
 */
export function pathMatches(path: string, prefix: string): boolean {
  if (path === prefix) return true;
  let pattern = pathCache.get(prefix);
  if (!pattern) {
    const endsInWord = /[A-Za-z0-9]$/.test(prefix);
    const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    pattern = new RegExp(`^${escaped}${endsInWord ? '/' : ''}`);
    pathCache.set(prefix, pattern);
  }
  return pattern.test(path);
}

/** The last path segment of a URL, percent-decoded when it can be. */
export function fileNameOf(url: string): string | undefined {
  const path = parse(url)?.pathname;
  if (!path) return undefined;
  const name = path.slice(path.lastIndexOf('/') + 1);
  if (!name) return undefined;
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

/**
 * Muting is per host, not per origin, so muting example.com also covers its
 * www form and every subdomain.
 */
export function originKey(url: string): string | null {
  const host = hostOf(url);
  if (!host) return null;
  return host.replace(/^www\./, '');
}

/** Bytes requested in a Range header. Such a request is never a whole file. */
export function isByteRange(url: string): boolean {
  return /[?&](?:bytes|bytestart|byteend|range)=/i.test(url);
}

/**
 * Reads a width hint out of a URL. Resizing endpoints put the pixel size in
 * the path, and it is better than nothing when the server reported none.
 */
export function dimensionsFromUrl(url: string): { width?: number; height?: number } {
  const path = parse(url)?.pathname ?? '';
  const size = path.match(/(\d{2,5})[xX](\d{2,5})(?:\.\w+)?$/);
  if (size) return { width: Number(size[1]), height: Number(size[2]) };
  const height = path.match(/(?:^|[^\d])(\d{3,4})p(?:[^\d]|$)/);
  if (height) return { height: Number(height[1]) };
  return {};
}

/** The filename in a Content-Disposition header, preferring the encoded form. */
export function fileNameFromDisposition(header: string | undefined): string | undefined {
  if (!header) return undefined;

  const encoded = header.match(/filename\*\s*=\s*(?:UTF-8|utf-8)''([^;]+)/i);
  if (encoded?.[1]) {
    try {
      return decodeURIComponent(encoded[1].trim());
    } catch {
      return encoded[1].trim();
    }
  }

  const plain = header.match(/filename\s*=\s*"?([^";]+)"?/i);
  return plain?.[1]?.trim() || undefined;
}

export function headerValue(
  headers: readonly HttpHeader[] | undefined,
  name: string,
): string | undefined {
  const wanted = name.toLowerCase();
  for (const header of headers ?? []) {
    if (header.name.toLowerCase() === wanted) return header.value ?? undefined;
  }
  return undefined;
}

export function parseIntOr(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : undefined;
}

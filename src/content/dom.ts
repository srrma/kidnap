/**
 * Reading media out of the document.
 *
 * The scrape is diffed against what has already been sent, so a page that
 * mutates constantly costs one message per new URL rather than a full resend
 * on every tick. On a long feed, a full resend every few hundred milliseconds
 * is the single most expensive thing this extension could do.
 */

import type { RawItem } from '../bus/protocol';
import { guessMime, hasKnownExtension } from '../core/kind';
import type { PageContext } from '../core/types';

const MEDIA_TAGS = 'img,video,audio,source,picture,track';

const LAZY_ATTRS = [
  'data-src',
  'data-original',
  'data-lazy-src',
  'data-url',
  'data-hi-res-src',
];

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE']);

/** Attributes worth reading per element type. */
const SOURCES: Record<string, string[]> = {
  IMG: ['src', 'srcset', ...LAZY_ATTRS],
  VIDEO: ['src', 'poster', 'data-src'],
  AUDIO: ['src', 'data-src'],
  SOURCE: ['src', 'srcset'],
  A: ['href'],
  TRACK: ['src'],
};

export interface ScrapeResult {
  items: RawItem[];
  page: PageContext;
}

export function scrape(document: Document, seen: Set<string>): ScrapeResult {
  const items: RawItem[] = [];

  for (const element of document.querySelectorAll<HTMLElement>(MEDIA_TAGS)) {
    if (SKIP_TAGS.has(element.tagName)) continue;
    if (!element.isConnected) continue;
    collect(element, items, seen);
  }

  collectBackgroundImages(document, items, seen);
  collectMeta(document, items, seen);
  collectLinks(document, items, seen);

  return { items, page: readPage(document) };
}

/**
 * Every URL this element could be showing, resolved the way the scrape
 * resolves it.
 *
 * The picker asks this of whatever the cursor is over, so a hovered element
 * and a scraped one produce identical strings and therefore match. Resolving
 * them separately would mean maintaining the attribute list twice, and the two
 * lists would disagree the first time a site needed a new lazy attribute.
 */
export function sourcesFor(element: Element): string[] {
  const attrs = SOURCES[element.tagName] ?? [];
  const out: string[] = [];

  for (const attr of attrs) {
    const value = element.getAttribute(attr);
    if (!value) continue;

    if (attr === 'srcset') {
      out.push(...parseSrcset(value, element).map((entry) => entry.url));
      continue;
    }
    if (attr.endsWith('href')) {
      /* Only links that clearly point at a file, not every anchor on the page. */
      if (looksLikeFile(value)) out.push(resolve(value, element) ?? '');
      continue;
    }
    out.push(resolve(value, element) ?? '');
  }

  /*
   * What the browser actually chose, which is what the sniffer saw and what the
   * item is keyed on. A picture element with a srcset the browser picked the
   * low-density entry from reports only that entry here.
   */
  const current = (element as HTMLImageElement | HTMLMediaElement).currentSrc;
  if (current) out.push(current);

  return out.filter(Boolean);
}

function collect(element: HTMLElement, items: RawItem[], seen: Set<string>): void {
  const attrs = SOURCES[element.tagName] ?? [];
  const before = items.length;

  for (const attr of attrs) {
    const value = element.getAttribute(attr);
    if (!value) continue;

    if (attr === 'srcset') {
      pushAll(parseSrcset(value, element), items, seen, element);
    } else if (attr.endsWith('href')) {
      /* Only links that clearly point at a file, not every anchor on the page. */
      if (looksLikeFile(value)) push(value, items, seen, element);
    } else {
      push(value, items, seen, element);
    }
  }

  if (items.length === before) return;
  const { width, height } = elementSize(element);
  for (const item of items.slice(before)) {
    item.width ??= width;
    item.height ??= height;
  }
}

function push(value: string, items: RawItem[], seen: Set<string>, element: HTMLElement): void {
  const url = resolve(value, element);
  if (!url || seen.has(url)) return;
  seen.add(url);
  items.push({
    url,
    tag: element.tagName.toLowerCase(),
    alt: element.getAttribute('alt') ?? element.getAttribute('aria-label') ?? undefined,
    title: element.getAttribute('title') ?? undefined,
    name: element.getAttribute('data-filename') ?? undefined,
    section: nearestHeading(element) ?? undefined,
  });
}

function pushAll(
  entries: Array<{ url: string; width?: number; height?: number }>,
  items: RawItem[],
  seen: Set<string>,
  element: HTMLElement,
): void {
  for (const entry of entries) {
    const before = items.length;
    push(entry.url, items, seen, element);
    const added = items[before];
    if (added) {
      added.width ??= entry.width;
      added.height ??= entry.height;
    }
  }
}

/** srcset entries with their width descriptors. */
function parseSrcset(
  value: string,
  base: Element,
): Array<{ url: string; width?: number; height?: number }> {
  const out: Array<{ url: string; width?: number; height?: number }> = [];
  for (const part of value.split(',')) {
    const [rawUrl, ...descriptors] = part.trim().split(/\s+/);
    if (!rawUrl) continue;
    const url = resolve(rawUrl, base);
    if (!url) continue;
    const entry: { url: string; width?: number; height?: number } = { url };
    for (const descriptor of descriptors) {
      const width = descriptor.match(/^(\d+)w$/);
      if (width) entry.width = Number(width[1]);
      const height = descriptor.match(/^(\d+)h$/);
      if (height) entry.height = Number(height[1]);
    }
    out.push(entry);
  }
  return out;
}

/*
 * How many elements are read for a background image in one sweep.
 *
 * A page with more elements than this gets a sparse sample past the budget,
 * not a complete one. Reading the computed style of every node on a page with
 * tens of thousands of them forces a style recalculation per node on every
 * sweep, which costs more than the feature is worth; raise the budget if the
 * pages you use are larger.
 */
const BACKGROUND_BUDGET = 3000;

function collectBackgroundImages(
  document: Document,
  items: RawItem[],
  seen: Set<string>,
): void {
  const elements = document.querySelectorAll<HTMLElement>('body *');
  const limit = Math.min(elements.length, BACKGROUND_BUDGET);
  for (let i = 0; i < limit; i += 1) {
    const element = elements[i] as HTMLElement;
    const style = element.ownerDocument.defaultView?.getComputedStyle(element);
    if (!style) continue;
    const value = style.backgroundImage;
    if (!value || value === 'none' || !value.includes('url(')) continue;

    for (const match of value.matchAll(/url\(["']?([^"')]+)["']?\)/g)) {
      const raw = match[1];
      if (!raw) continue;
      const url = resolve(raw, element);
      if (!url || seen.has(url)) continue;
      if (!guessMime(url)) continue;
      seen.add(url);
      items.push({ url, tag: 'css', alt: element.getAttribute('aria-label') ?? undefined });
    }
  }
}

function collectMeta(document: Document, items: RawItem[], seen: Set<string>): void {
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[content]')) {
    const key = (
      meta.getAttribute('property') ??
      meta.getAttribute('name') ??
      ''
    ).toLowerCase();
    if (!/^(og:(image|video|audio)|twitter:(image|player:stream))$/.test(key)) continue;
    const content = meta.content;
    if (!content) continue;
    const url = resolve(content, meta);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    items.push({ url, tag: 'meta', name: key });
  }
}

function collectLinks(document: Document, items: RawItem[], seen: Set<string>): void {
  for (const anchor of document.querySelectorAll<HTMLAnchorElement>('a[download], a[href]')) {
    const href = anchor.getAttribute('href');
    if (!href || href.startsWith('#')) continue;

    /*
     * A magnet is the pointer itself: nothing to resolve against the page and
     * nothing to fetch, so it is taken as it stands, with its dn parameter for
     * a name when the anchor text has nothing better.
     */
    if (href.startsWith('magnet:')) {
      if (seen.has(href)) continue;
      seen.add(href);
      const anchorText = anchor.textContent?.trim().slice(0, 120) || undefined;
      let name: string | undefined = anchorText;
      try {
        name = new URL(href).searchParams.get('dn') ?? anchorText;
      } catch {
        /* a magnet this malformed is not worth a row anyway */
      }
      items.push({ url: href, tag: 'a', name, alt: anchorText });
      continue;
    }

    if (!anchor.hasAttribute('download') && !looksLikeFile(href)) continue;
    const url = resolve(href, anchor);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    items.push({ url, tag: 'a', alt: anchor.textContent?.trim().slice(0, 120) || undefined });
  }
}

/* A download link is often an archive rather than media, which is why zip is
   matched here and not in the shared extension table. */
const ARCHIVE = /\.zip(?:$|[?#])/i;

function looksLikeFile(value: string): boolean {
  const path = value.split('?')[0] ?? value;
  return hasKnownExtension(path) || ARCHIVE.test(path);
}

function resolve(value: string, base: Element): string | null {
  const trimmed = value.trim();
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('javascript:')) return null;
  try {
    const url = new URL(trimmed, base.ownerDocument.baseURI);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    url.hash = '';
    return url.href;
  } catch {
    return null;
  }
}

function elementSize(element: HTMLElement): { width?: number; height?: number } {
  if (element instanceof HTMLImageElement && element.naturalWidth > 0) {
    return { width: element.naturalWidth, height: element.naturalHeight };
  }
  const rect = element.getBoundingClientRect?.();
  if (rect && rect.width > 0) {
    return { width: Math.round(rect.width), height: Math.round(rect.height) };
  }
  const width = Number.parseInt(element.getAttribute('width') ?? '', 10);
  const height = Number.parseInt(element.getAttribute('height') ?? '', 10);
  return {
    width: Number.isFinite(width) && width > 0 ? width : undefined,
    height: Number.isFinite(height) && height > 0 ? height : undefined,
  };
}

/** The nearest preceding heading, which is usually a caption for the media. */
function nearestHeading(element: Element): string | null {
  let node: Element | null = element.parentElement;
  for (let depth = 0; node && depth < 6; depth += 1) {
    const heading = node.querySelector('h1,h2,h3,h4,h5,h6,figcaption');
    const text = heading?.textContent?.trim();
    if (text) return text.slice(0, 200);
    node = node.parentElement;
  }
  return null;
}

export function readPage(document: Document): PageContext {
  const meta = (selector: string): string | undefined =>
    document.querySelector<HTMLMetaElement>(selector)?.content ?? undefined;

  return {
    url: document.location?.href ?? '',
    title: document.title || meta('meta[property="og:title"]') || undefined,
    description: meta('meta[name="description"]') ?? meta('meta[property="og:description"]'),
    author: meta('meta[name="author"]') ?? meta('meta[property="article:author"]'),
    image:
      resolve(meta('meta[property="og:image"]') ?? '', document.documentElement) ?? undefined,
    published: meta('meta[property="article:published_time"]'),
  };
}

/** Walks the document once, for the first paint after load. */
export function firstSweep(document: Document): ScrapeResult {
  return scrape(document, new Set<string>());
}

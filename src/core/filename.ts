/**
 * Turning a detected URL into a filename someone will recognise in a folder
 * six months later.
 *
 * Two constraints fight here: the name should say what the file is, and it has
 * to survive every filesystem the user might save to.
 */

import { extensionOf } from './kind';
import type { MediaItem } from './types';
import { displayHost, fileNameOf } from './url';

/** Characters Windows rejects outright, plus control characters. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are the point
const ILLEGAL = /[<>:"/\\|?*\x00-\x1f\x7f]/g;

/** Reserved device names on Windows, usable with any extension. */
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/** Most filesystems stop at 255 bytes; leave room for a " (2)" collision suffix. */
const MAX_BYTES = 200;

interface TemplateVars {
  site: string;
  kind: string;
  index: number;
  name: string;
  ext: string;
}

export const DEFAULT_TEMPLATE = '{site}-{kind}-{index}-{name}.{ext}';

function applyTemplate(template: string, vars: TemplateVars): string {
  return template.replace(
    /\{(site|kind|index|name|ext)\}/g,
    (_match, key: keyof TemplateVars) => String(vars[key]),
  );
}

/**
 * Removes anything that breaks a path on Windows, macOS or Linux, collapses
 * runs of separators, and trims the trailing dots and spaces Windows silently
 * strips anyway.
 */
function sanitize(input: string, fallback = 'download'): string {
  let name = input.replace(ILLEGAL, '-').replace(/\s+/g, ' ').trim();
  name = name.replace(/^[.\s]+|[.\s]+$/g, '').replace(/-{2,}/g, '-');

  /*
   * Windows reserves these with any extension, so the check is on the stem.
   * "con.jpg" is a device and has to be replaced; "report-con" is an ordinary
   * file and must not be. Testing the whole name made the guard unreachable
   * for every template that surrounds the name with a site or an index. Only
   * the stem is replaced, so the file keeps the extension it was given.
   */
  if (name === '') return truncateBytes(fallback, MAX_BYTES);
  const stem = name.replace(/\.[^.]+$/, '');
  if (RESERVED.test(stem)) return truncateBytes(fallback + name.slice(stem.length), MAX_BYTES);
  return truncateBytes(name, MAX_BYTES);
}

/** Truncates on a byte budget without splitting a UTF-8 sequence. */
function truncateBytes(input: string, max: number): string {
  const bytes = new TextEncoder().encode(input);
  if (bytes.length <= max) return input;
  let end = max;
  while (end > 0 && (bytes[end] ?? 0) >= 0x80 && (bytes[end] ?? 0) < 0xc0) end -= 1;
  return new TextDecoder().decode(bytes.subarray(0, end));
}

/**
 * Drops a trailing copy marker so a file that was already saved once does not
 * gain a suffix every time the page reloads.
 *
 * A parenthesised number is dropped because that is the shape a browser's
 * duplicate counter takes. A bare number after a space is left alone, because
 * "Episode 2" is an ordinary title and not a copy of episode one.
 */
function stripNoise(name: string): string {
  return name
    .replace(/[ _-]?\(copy( \d+)?\)$/i, '')
    .replace(/\s*\(\d{1,3}\)$/, '')
    .replace(/[_-]\d{1,3}$/, '');
}

function stripExtension(name: string): string {
  return name.replace(/\.[a-z0-9]{2,5}$/i, '');
}

function extensionFromMime(mime: string | undefined): string | undefined {
  if (!mime) return undefined;
  const known: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'image/avif': 'avif',
    'image/svg+xml': 'svg',
    'video/mp4': 'mp4',
    'video/webm': 'webm',
    'video/quicktime': 'mov',
    'audio/mpeg': 'mp3',
    'audio/mp4': 'm4a',
    'audio/ogg': 'ogg',
    'audio/flac': 'flac',
    'audio/wav': 'wav',
    'application/pdf': 'pdf',
    /* Font URLs on Adobe's CDN have no extension at all, so the mime is the
       only thing that can give the saved file a usable one. */
    'font/woff2': 'woff2',
    'font/woff': 'woff',
    'font/ttf': 'ttf',
    'font/otf': 'otf',
    'application/font-woff2': 'woff2',
    'application/font-sfnt': 'ttf',
    'application/x-font-ttf': 'ttf',
  };
  return known[mime.toLowerCase().split(';')[0] ?? ''];
}

export function buildFilename(
  item: MediaItem,
  template: string,
  folder: string,
  index: number,
): string {
  const fromUrl = fileNameOf(item.url);
  /*
   * Trimmed here rather than left to sanitize, which only sees the assembled
   * filename and so only trims the far ends of it. A page-supplied title with
   * a trailing space or a leading dot landed in the middle of the name.
   *
   * An empty name becomes a word rather than nothing, because a template that
   * surrounds the name with a site and an index would otherwise produce a
   * file called ".jpg".
   */
  const base =
    stripExtension(stripNoise(item.name ?? fromUrl ?? ''))
      .trim()
      .replace(/^[.\s]+|[.\s]+$/g, '') || 'download';
  const ext = extensionOf(item.url) ?? extensionFromMime(item.mime) ?? 'bin';

  const filename = sanitize(
    applyTemplate(template, {
      site: displayHost(item.url),
      kind: item.kind,
      index,
      name: base,
      ext,
    }),
  );

  const prefix = folder.replace(/^\/+|\/+$/g, '');
  return prefix ? `${prefix}/${filename}` : filename;
}

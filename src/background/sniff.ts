/**
 * Passive network observation.
 *
 * The listener only observes. It never blocks, never rewrites and never
 * returns a blocking response, so nothing on the page changes behavior
 * because Kidnap is installed. Response headers are requested with
 * extraHeaders so the content type is the real one rather than the
 * CORS-filtered version.
 *
 * webRequest is used rather than declarativeNetRequest because detection needs
 * to read values that DNR deliberately keeps out of the extension's reach.
 */

import { hasKnownExtension } from '../core/kind';
import type { Settings } from '../core/types';
import { fileNameFromDisposition, headerValue, parseIntOr } from '../core/url';
import { api } from '../platform';
import { isMuted, type Report } from './ingest';

/** Content types worth a closer look, for servers that hide behind octet-stream. */
const INTERESTING = [
  'image/',
  'video/',
  'audio/',
  'application/vnd.apple.mpegurl',
  'application/x-mpegurl',
  'audio/mpegurl',
  'application/dash+xml',
  'application/pdf',
  'application/vnd.ms-sstr+xml',
  'application/x-bittorrent',
];

/** Response headers that mean the bytes are encrypted and cannot be saved. */
const PROTECTED_TYPES = [
  'application/drm',
  'application/vnd.ms-playready',
  'application/vnd.apple.mpegurl+cenc',
];

/**
 * Whether a request came from the extension itself.
 *
 * The panel shows a thumbnail of every image it lists, and the browser fetches
 * that thumbnail like any other image. Those requests belong to us and are
 * attributed to whichever tab the panel is open against, so taking them at
 * face value wrote a second copy of the tab's media into the tab the panel
 * happened to be pointed at.
 */
function isOwnRequest(details: chrome.webRequest.OnHeadersReceivedDetails): boolean {
  const own = api.runtime.getURL('');
  const prefix = own.slice(0, own.lastIndexOf('/') + 1);
  const bare = prefix.slice(0, prefix.length - 1);
  /*
   * The document and origin fields are not in every version of the type, and
   * the initiator is enough on its own: a request made by one of our own pages
   * carries our own origin as the thing that started it.
   */
  const extra = details as unknown as { documentUrl?: string; originUrl?: string };
  return (
    details.initiator === bare ||
    extra.documentUrl?.startsWith(prefix) === true ||
    extra.originUrl?.startsWith(prefix) === true
  );
}

export function inspect(
  details: chrome.webRequest.OnHeadersReceivedDetails,
  settings: Settings,
): Report | null {
  if (details.tabId < 0) return null;
  if (isOwnRequest(details)) return null;
  if (isMuted(details.url, settings)) return null;

  const contentType = headerValue(details.responseHeaders, 'content-type');
  const type = contentType?.split(';')[0]?.trim().toLowerCase() ?? '';

  if (PROTECTED_TYPES.some((prefix) => type.startsWith(prefix))) {
    /*
     * Marked, not merely classified. Kind alone left a PlayReady manifest as an
     * ordinary document and a CENC playlist as an ordinary stream, both with a
     * working download control, which is the outcome the position rules out.
     */
    return {
      url: details.url,
      detector: 'network',
      mime: contentType,
      name: 'Protected content',
      protected: true,
      protectedReason: 'Encrypted for delivery. The bytes cannot be reconstructed.',
    };
  }

  const interesting = INTERESTING.some((prefix) => type.startsWith(prefix));
  if (!interesting && !hasKnownExtension(details.url)) return null;

  const disposition = headerValue(details.responseHeaders, 'content-disposition');

  return {
    url: details.url,
    detector: 'network',
    mime: contentType,
    bytes: parseIntOr(headerValue(details.responseHeaders, 'content-length')),
    name: fileNameFromDisposition(disposition) ?? fileNameOfPath(details.url),
    etag: headerValue(details.responseHeaders, 'etag'),
    lastModified: headerValue(details.responseHeaders, 'last-modified'),
  };
}

/**
 * A file extension worth keeping even when the server sends a generic type.
 * JSON is deliberately absent: every site fetches configuration for itself,
 * and listing settings.json beside the actual media is worse than missing it.
 */
function fileNameOfPath(url: string): string | undefined {
  try {
    const name = new URL(url).pathname.split('/').pop();
    return name || undefined;
  } catch {
    return undefined;
  }
}

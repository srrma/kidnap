/**
 * Turning whatever a detector reported into a stored item.
 *
 * Every channel funnels through here so that classification, the noise filter
 * and the metadata merge happen exactly once and in one order. A channel that
 * built its own item would be a second, disagreeing idea of what a detected
 * thing is.
 */

import { classify, guessMime, isManifestUrl } from '../core/kind';
import { isNoise } from '../core/noise';
import type { Detector, MediaItem, Settings } from '../core/types';
import { dimensionsFromUrl, fileNameOf, originKey } from '../core/url';

export interface Report {
  url: string;
  detector: Detector;
  mime?: string;
  bytes?: number;
  width?: number;
  height?: number;
  name?: string;
  alt?: string;
  title?: string;
  section?: string;
  etag?: string;
  lastModified?: string;
  pageUrl?: string;
  pageTitle?: string;
  /** Set by a detector that knows the bytes are encrypted and unsaveable. */
  protected?: boolean;
  protectedReason?: string;

  /*
   * Only an add-on knows these. The network sniffer has no way to learn an
   * author or a caption, so they are absent for sniffed media and present for
   * add-on media.
   */
  author?: string;
  caption?: string;
  published?: string;
  postId?: string;

  /*
   * Also only an add-on knows these. They are what separates one row from its
   * own renditions, so dropping them here is what makes a group of six variants
   * of one post arrive as six separate rows.
   */
  label?: string;
  duration?: number;
  bitrate?: number;
  codecs?: string;
  thumbnail?: string;
  groupId?: string;
  album?: string;
  track?: string;
}

/**
 * @returns the item to store, or null when the URL is not media or is noise.
 */
export function build(
  report: Report,
  tabId: number,
  settings: Settings,
  now = Date.now(),
  rewrite: (url: string) => string = (url) => url,
): MediaItem | null {
  /*
   * A magnet URI is the pointer itself: there is no file to fetch and no
   * origin to fetch it from, so it cannot pass an http check. It is still a
   * thing the page offered, and the swarm it names is someone else's client's
   * business (ADR 0011).
   */
  const magnet = report.url.startsWith('magnet:');
  if (!magnet && !report.url.startsWith('http')) return null;

  /*
   * The rewrite runs before anything is measured, because it can change the
   * extension and therefore both the kind and whether the URL looks like noise.
   */
  const url = rewrite(report.url);
  const mime = report.mime ?? guessMime(url);
  const kind = magnet ? 'torrent' : isManifestUrl(url) ? 'stream' : classify(url, mime);
  /*
   * Protected content is kept even when it classifies as nothing. Dropping it
   * reported a correctly handled encrypted response as a detection failure, and
   * the row is the only place the user is told why the file cannot be saved.
   */
  if (!kind && !report.protected) return null;

  const fromUrl = dimensionsFromUrl(url);
  const width = report.width ?? fromUrl.width;
  const height = report.height ?? fromUrl.height;

  if (
    isNoise(
      { url, kind, mime, bytes: report.bytes, width, height },
      settings.strictness,
      settings.minImageBytes,
    )
  ) {
    return null;
  }

  const name = report.name ?? fileNameOf(url);

  return {
    id: '',
    url,
    kind: kind ?? 'document',
    detector: report.detector,
    tabId,
    foundAt: now,
    mime,
    bytes: report.bytes,
    width,
    height,
    name,
    alt: report.alt,
    author: report.author,
    caption: report.caption,
    published: report.published,
    postId: report.postId,
    pageUrl: report.pageUrl,
    pageTitle: report.pageTitle ?? report.title,
    etag: report.etag,
    lastModified: report.lastModified,
    protected: report.protected,
    protectedReason: report.protectedReason,
    label: report.label,
    duration: report.duration,
    bitrate: report.bitrate,
    codecs: report.codecs,
    thumbnail: report.thumbnail,
    groupId: report.groupId,
    album: report.album,
    track: report.track,
  };
}

/** A detector must stand down on a host the user has muted. */
export function isMuted(url: string, settings: Settings): boolean {
  const host = originKey(url);
  if (!host) return false;
  return settings.mutedHosts.some((muted) => host === muted || host.endsWith(`.${muted}`));
}

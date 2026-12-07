/**
 * The torrent preview.
 *
 * The boundary is ADR 0011: the pointer is read and shown, the swarm it names
 * is not joined. A .torrent is fetched once, when the sheet opens, the way a
 * font specimen is; a magnet needs no fetch at all, because the URI is the
 * data. Both views end on the same note -- what Kidnap did and did not do with
 * the pointer.
 */

import {
  type MagnetSummary,
  magnetParts,
  readTorrent,
  type TorrentSummary,
  toHex,
} from '../core/torrent';
import type { MediaItem } from '../core/types';
import { bytes, el } from './dom';

/** Beyond this a .torrent is a listing, not a file worth a preview. */
const MAX_BYTES = 16_000_000;

/** A piece-hash array can carry thousands of files; the sheet shows a bound. */
const MAX_FILES = 40;

const MAX_TRACKERS = 6;

export function torrentPanel(item: MediaItem): HTMLElement {
  const host = el('div', { class: 'torrent-host' });

  if (item.url.startsWith('magnet:')) {
    host.replaceChildren(magnetView(magnetParts(item.url)));
    return host;
  }

  host.append(
    el('div', { class: 'state' }, [
      el('div', { class: 'state-title' }, ['Reading the torrent']),
      el('div', { class: 'state-detail' }, ['Fetching the file so its contents can be shown.']),
    ]),
  );

  void (async () => {
    try {
      const response = await fetch(item.url, { credentials: 'include' });
      if (!response.ok) throw new Error(`the server answered ${response.status}`);
      const buffer = await response.arrayBuffer();
      if (buffer.byteLength > MAX_BYTES) {
        throw new Error('the torrent file is too large to preview');
      }
      const summary = readTorrent(new Uint8Array(buffer));
      if (!summary) throw new Error('the file is not a readable torrent');
      let hash: string | undefined;
      if (summary.infoBytes) {
        /* The copy also gives WebCrypto the plain-ArrayBuffer view it asks for. */
        const info = new Uint8Array(summary.infoBytes);
        const digest = await crypto.subtle.digest('SHA-1', info);
        hash = toHex(new Uint8Array(digest));
      }
      host.replaceChildren(torrentView(summary, hash));
    } catch (error) {
      host.replaceChildren(
        el('div', { class: 'state' }, [
          el('div', { class: 'state-title' }, ['The torrent could not be read']),
          el('div', { class: 'state-detail' }, [
            error instanceof Error
              ? error.message
              : 'The file could not be read. Saving it may still work.',
          ]),
        ]),
      );
    }
  })();

  return host;
}

function torrentView(summary: TorrentSummary, infoHash: string | undefined): HTMLElement {
  const files =
    summary.files.length > 0
      ? el(
          'div',
          { class: 'torrent-files' },
          summary.files
            .slice(0, MAX_FILES)
            .map((file) =>
              el('div', { class: 'torrent-line' }, [
                el('span', { class: 'torrent-path', title: file.path }, [
                  file.path || '(unnamed)',
                ]),
                el('span', { class: 'torrent-size' }, [bytes(file.bytes)]),
              ]),
            ),
        )
      : undefined;
  const more =
    summary.files.length > MAX_FILES
      ? el('div', { class: 'torrent-line' }, [
          `${summary.files.length - MAX_FILES} more file${summary.files.length - MAX_FILES === 1 ? '' : 's'}`,
        ])
      : undefined;

  const trackers =
    summary.trackers.length > 0
      ? el(
          'div',
          { class: 'torrent-files' },
          summary.trackers
            .slice(0, MAX_TRACKERS)
            .map((tracker) => el('div', { class: 'torrent-path', title: tracker }, [tracker])),
        )
      : undefined;
  const moreTrackers =
    summary.trackers.length > MAX_TRACKERS
      ? el('div', { class: 'torrent-line' }, [
          `${summary.trackers.length - MAX_TRACKERS} more tracker${summary.trackers.length - MAX_TRACKERS === 1 ? '' : 's'}`,
        ])
      : undefined;

  return el('div', { class: 'torrent-view' }, [
    pairs([
      ['Name', summary.name],
      ['Info hash', infoHash ? el('span', { class: 'torrent-hash' }, [infoHash]) : undefined],
      ['Size', summary.totalBytes ? bytes(summary.totalBytes) : undefined],
      ['Files', summary.files.length > 0 ? String(summary.files.length) : undefined],
    ]),
    ...(files ? [files] : []),
    ...(more ? [more] : []),
    pairs([['Trackers', trackers ? String(summary.trackers.length) : undefined]]),
    ...(trackers ? [trackers] : []),
    ...(moreTrackers ? [moreTrackers] : []),
    el('div', { class: 'torrent-note' }, [
      'Kidnap reads and saves the pointer. Fetching the swarm is your torrent client’s job.',
    ]),
  ]);
}

function magnetView(parts: MagnetSummary | null): HTMLElement {
  const hash = parts?.infoHash
    ? el('span', { class: 'torrent-hash' }, [parts.infoHash])
    : undefined;
  return el('div', { class: 'torrent-view' }, [
    pairs([
      ['Name', parts?.name],
      ['Info hash', hash],
      [
        'Trackers',
        parts && parts.trackers.length > 0 ? String(parts.trackers.length) : undefined,
      ],
    ]),
    el('div', { class: 'torrent-note' }, [
      'A magnet is the pointer itself: nothing is fetched, and saving hands it to your torrent client.',
    ]),
  ]);
}

function pairs(rows: Array<[string, string | HTMLElement | undefined]>): HTMLElement {
  const list = el('dl', { class: 'meta' });
  for (const [label, value] of rows) {
    if (!value) continue;
    list.append(el('dt', {}, [label]), el('dd', {}, [value]));
  }
  return list;
}

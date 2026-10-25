/**
 * What is true of a torrent pointer, regardless of where it came from.
 *
 * The boundary is recorded in ADR 0011: pointers are detected, previewed and
 * saved; the swarm they name is someone else's client's business. Everything
 * here is therefore display-only — bencode in, values out, nothing that talks
 * to a tracker, a DHT or a peer, and nothing that reads a piece.
 */

interface BencodeBase {
  start: number;
  end: number;
}

/** A byte string: start/end span its payload. */
export interface BencodeBytes extends BencodeBase {
  t: 'bytes';
}

/** An integer: start/end span its whole `i…e` encoding. */
export interface BencodeInt extends BencodeBase {
  t: 'int';
  value: number;
}

/** A list: start/end span its whole `l…e` encoding. */
export interface BencodeList extends BencodeBase {
  t: 'list';
  items: BencodeValue[];
}

/** A dict: start/end span its whole `d…e` encoding. */
export interface BencodeDict extends BencodeBase {
  t: 'dict';
  entries: Map<string, BencodeValue>;
}

export type BencodeValue = BencodeBytes | BencodeInt | BencodeList | BencodeDict;

const MAX_DEPTH = 64;

const utf8 = new TextDecoder('utf-8', { fatal: false });

/** Decodes the UTF-8 payload of a byte-string value. */
export function bencodeText(value: BencodeValue, input: Uint8Array): string | undefined {
  if (value.t !== 'bytes') return undefined;
  return utf8.decode(input.subarray(value.start, value.end));
}

/**
 * Decodes one bencode value, keeping each value's span over the input so the
 * encoded bytes of the `info` dict can be hashed verbatim. A re-encode would
 * not be bit-identical, and the info hash is only defined over the original.
 *
 * Returns null for anything malformed: a truncated length, a dict whose key
 * is not a byte string, a depth past the cap. The decoder is display-only, so
 * failing closed is the whole error handling.
 */
export function decodeBencode(
  input: Uint8Array,
  from = 0,
  depth = 0,
): { value: BencodeValue; next: number } | null {
  if (depth > MAX_DEPTH || from >= input.length) return null;
  const start = from;
  const first = input[from];

  if (first === 0x69 /* i */) {
    const end = input.indexOf(0x65 /* e */, start);
    if (end === -1) return null;
    const digits = utf8.decode(input.subarray(start + 1, end));
    if (!/^-?(0|[1-9]\d*)$/.test(digits)) return null;
    return { value: { t: 'int', value: Number(digits), start, end: end + 1 }, next: end + 1 };
  }

  if (first === 0x6c /* l */) {
    const items: BencodeValue[] = [];
    let pos = start + 1;
    for (;;) {
      if (pos >= input.length) return null;
      if (input[pos] === 0x65 /* e */) {
        return { value: { t: 'list', items, start, end: pos + 1 }, next: pos + 1 };
      }
      const decoded = decodeBencode(input, pos, depth + 1);
      if (!decoded) return null;
      items.push(decoded.value);
      pos = decoded.next;
    }
  }

  if (first === 0x64 /* d */) {
    const entries = new Map<string, BencodeValue>();
    let pos = start + 1;
    for (;;) {
      if (pos >= input.length) return null;
      if (input[pos] === 0x65 /* e */) {
        return { value: { t: 'dict', entries, start, end: pos + 1 }, next: pos + 1 };
      }
      const key = decodeBencode(input, pos, depth + 1);
      if (!key || key.value.t !== 'bytes') return null;
      const value = decodeBencode(input, key.next, depth + 1);
      if (!value) return null;
      entries.set(utf8.decode(input.subarray(key.value.start, key.value.end)), value.value);
      pos = value.next;
    }
  }

  /* <decimal length>:<bytes> */
  const colon = input.indexOf(0x3a /* : */, start);
  if (colon === -1) return null;
  const lengthText = utf8.decode(input.subarray(start, colon));
  if (!/^(0|[1-9]\d*)$/.test(lengthText)) return null;
  const length = Number(lengthText);
  const content = colon + 1;
  if (length < 0 || content + length > input.length) return null;
  return {
    value: { t: 'bytes', start: content, end: content + length },
    next: content + length,
  };
}

export interface TorrentFile {
  path: string;
  bytes: number;
}

export interface TorrentSummary {
  name?: string;
  files: TorrentFile[];
  totalBytes?: number;
  trackers: string[];
  /** The raw encoded `info` dict — the input to its SHA-1 info hash. */
  infoBytes: Uint8Array | null;
}

/**
 * Reads the display-relevant fields out of a .torrent file. The input is the
 * raw file, so the `info` span can be returned for hashing verbatim.
 */
export function readTorrent(input: Uint8Array): TorrentSummary | null {
  const root = decodeBencode(input);
  if (!root || root.value.t !== 'dict') return null;

  const summary: TorrentSummary = { files: [], trackers: [], infoBytes: null };

  const info = root.value.entries.get('info');
  if (info && info.t === 'dict') {
    summary.infoBytes = input.subarray(info.start, info.end);

    const name = info.entries.get('name');
    if (name) summary.name = bencodeText(name, input);

    const length = info.entries.get('length');
    if (length && length.t === 'int') summary.totalBytes = length.value;

    const files = info.entries.get('files');
    if (files && files.t === 'list') {
      let total = 0;
      for (const entry of files.items) {
        if (entry.t !== 'dict') continue;
        const filePath = entry.entries.get('path');
        const fileLength = entry.entries.get('length');
        const segments =
          filePath && filePath.t === 'list'
            ? filePath.items.map((segment) => bencodeText(segment, input) ?? '')
            : [];
        const bytes = fileLength && fileLength.t === 'int' ? fileLength.value : 0;
        total += bytes;
        summary.files.push({ path: segments.join('/'), bytes });
      }
      if (summary.totalBytes === undefined) summary.totalBytes = total;
    }
  }

  const announce = root.value.entries.get('announce');
  if (announce) {
    const text = bencodeText(announce, input);
    if (text) summary.trackers.push(text);
  }
  const announceList = root.value.entries.get('announce-list');
  if (announceList && announceList.t === 'list') {
    for (const tier of announceList.items) {
      if (tier.t !== 'list') continue;
      for (const tracker of tier.items) {
        const text = bencodeText(tracker, input);
        if (text && !summary.trackers.includes(text)) summary.trackers.push(text);
      }
    }
  }

  return summary;
}

export interface MagnetSummary {
  name?: string;
  infoHash?: string;
  trackers: string[];
}

/**
 * Reads a magnet URI. The magnet is the pointer itself, so everything it
 * carries — hash, display name, tracker — is display or hand-off data, and
 * nothing here fetches anything.
 */
export function magnetParts(uri: string): MagnetSummary | null {
  let parsed: URL;
  try {
    parsed = new URL(uri);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'magnet:') return null;

  const out: MagnetSummary = { trackers: [] };
  for (const xt of parsed.searchParams.getAll('xt')) {
    if (xt.startsWith('urn:btih:')) {
      out.infoHash = xt.slice('urn:btih:'.length);
      break;
    }
  }
  const dn = parsed.searchParams.get('dn');
  if (dn) out.name = dn;
  out.trackers = parsed.searchParams.getAll('tr');
  return out;
}

/** Lowercase hex, for an info hash the panel hashed with WebCrypto. */
export function toHex(bytes: Uint8Array): string {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

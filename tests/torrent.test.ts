import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  bencodeText,
  decodeBencode,
  magnetParts,
  readTorrent,
  toHex,
} from '../src/core/torrent';

const text = (value: string): Uint8Array => new TextEncoder().encode(value);

/* A minimal encoder, so the malformed-shaped inputs below are built from data
   rather than hand-counted bytes. The decoder under test is the only reader. */
const bstr = (value: string): string => `${new TextEncoder().encode(value).length}:${value}`;
const bint = (value: number): string => `i${value}e`;
const blist = (...items: string[]): string => `l${items.join('')}e`;
const bdict = (...entries: Array<[string, string]>): string =>
  `d${entries.map(([key, value]) => `${bstr(key)}${value}`).join('')}e`;

describe('the bencode decoder', () => {
  it('decodes integers, byte strings, lists and dicts', () => {
    const input = text('i42e4:spaml3:aee');
    const root = decodeBencode(input);
    expect(root).not.toBeNull();
    if (!root || root.value.t !== 'list') return;
    expect(root.value.items).toHaveLength(2);
    expect(bencodeText(root.value.items[0]!, input)).toBe('spam');
    expect(root.value.items[1]).toMatchObject({ t: 'int', value: 42 });
  });

  it('decodes a dict with byte keys', () => {
    const input = text('d4:name4:teste');
    const root = decodeBencode(input);
    expect(root?.value.t).toBe('dict');
  });

  it('rejects malformed input', () => {
    expect(decodeBencode(text('i42'))).toBeNull(); // no terminator
    expect(decodeBencode(text('i4xe'))).toBeNull(); // bad digits
    expect(decodeBencode(text('9:short'))).toBeNull(); // length past the end
    expect(decodeBencode(text('d4:name'))).toBeNull(); // truncated dict
    expect(decodeBencode(text('de'))).not.toBeNull(); // empty dict is fine
  });

  it('keeps spans so encoded bytes can be hashed verbatim', () => {
    const input = text('d4:infod4:name4:testee');
    const root = decodeBencode(input);
    if (!root || root.value.t !== 'dict') return;
    const info = root.value.entries.get('info');
    expect(info?.start).toBe(7);
    expect(info?.end).toBe(21);
    expect(input.subarray(info!.start, info!.end)).toEqual(text('d4:name4:teste'));
  });

  it('survives deep nesting without blowing the stack', () => {
    const input = text('l'.repeat(200) + 'e'.repeat(200));
    expect(decodeBencode(input)).toBeNull();
  });
});

describe('reading a torrent file', () => {
  it('reads the fixture captured from a live release', () => {
    const bytes = new Uint8Array(
      readFileSync(
        resolve(import.meta.dirname, 'fixtures/ubuntu-24.04.3-desktop-amd64.iso.torrent'),
      ),
    );
    const summary = readTorrent(bytes);
    expect(summary).not.toBeNull();
    expect(summary?.name).toBe('ubuntu-24.04.3-desktop-amd64.iso');
    /* A single-file torrent carries its size on info.length and no file list. */
    expect(summary?.files).toEqual([]);
    expect(summary?.totalBytes).toBe(6_345_887_744);
    expect(summary?.trackers).toEqual([
      'https://torrent.ubuntu.com/announce',
      'https://ipv6.torrent.ubuntu.com/announce',
    ]);
    /* The info hash, pinned: it is the SHA-1 of the encoded info dict this
       parser returns, and it is what every BitTorrent tool reports for this
       file. If the span logic ever returns the wrong bytes, this fails. */
    const hash = createHash('sha1')
      .update(summary?.infoBytes ?? new Uint8Array())
      .digest('hex');
    expect(hash).toBe('d160b8d8ea35a5b4e52837468fc8f03d55cef1f7');
  });

  it('sums the files of a multi-file torrent', () => {
    const bytes = text(
      bdict([
        'info',
        bdict([
          'files',
          blist(
            bdict(['length', bint(5)], ['path', blist(bstr('a'))]),
            bdict(['length', bint(7)], ['path', blist(bstr('b'))]),
          ),
        ]),
      ]),
    );
    const summary = readTorrent(bytes);
    expect(summary?.files).toEqual([
      { path: 'a', bytes: 5 },
      { path: 'b', bytes: 7 },
    ]);
    expect(summary?.totalBytes).toBe(12);
    expect(summary?.trackers).toEqual([]);
  });

  it('reads announce and dedupes announce-list', () => {
    const bytes = text(
      bdict(
        ['announce', bstr('http://a')],
        ['announce-list', blist(blist(bstr('http://a')), blist(bstr('http://b')))],
      ),
    );
    const summary = readTorrent(bytes);
    expect(summary?.trackers).toEqual(['http://a', 'http://b']);
  });

  it('returns an empty summary for a torrent with no info dict', () => {
    expect(readTorrent(text(bdict(['announce', bstr('http://a')])))).toEqual({
      files: [],
      trackers: ['http://a'],
      infoBytes: null,
    });
  });

  it('fails closed on input that is not bencode', () => {
    expect(readTorrent(text('<html>not a torrent</html>'))).toBeNull();
  });
});

describe('reading a magnet uri', () => {
  it('reads the hash, the name and the trackers', () => {
    const parts = magnetParts(
      'magnet:?xt=urn:btih:ABCDEF0123456789ABCDEF0123456789ABCDEF01&dn=Some+Torrent&tr=http%3A%2F%2Fa%2Fannounce&tr=http%3A%2F%2Fb%2Fannounce',
    );
    expect(parts?.infoHash).toBe('ABCDEF0123456789ABCDEF0123456789ABCDEF01');
    expect(parts?.name).toBe('Some Torrent');
    expect(parts?.trackers).toEqual(['http://a/announce', 'http://b/announce']);
  });

  it('survives a magnet with no xt', () => {
    expect(magnetParts('magnet:?dn=nameless')?.name).toBe('nameless');
  });

  it('rejects uris that are not magnets', () => {
    expect(magnetParts('https://c.example/a.torrent')).toBeNull();
    expect(magnetParts('not a uri')).toBeNull();
  });
});

describe('toHex', () => {
  it('is lowercase and zero-padded', () => {
    expect(toHex(new Uint8Array([0x0a, 0xff, 0x01]))).toBe('0aff01');
  });
});

import { describe, expect, it } from 'vitest';
import {
  consolidate,
  pixels,
  renditionIdentity,
  sortItems,
  totalBytes,
} from '../src/core/rows';
import type { MediaItem } from '../src/core/types';

function item(overrides: Partial<MediaItem> = {}): MediaItem {
  return {
    id: '1:a',
    url: 'https://cdn.example/a.jpg',
    kind: 'image',
    detector: 'network',
    tabId: 1,
    foundAt: 1,
    ...overrides,
  };
}

describe('consolidate', () => {
  it('merges two sightings of one url, keeping the richer metadata', () => {
    const rows = consolidate([
      item({ detector: 'network' }),
      item({ detector: 'dom', alt: 'a cat', bytes: 1234 }),
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.alt).toBe('a cat');
    expect(rows[0]?.bytes).toBe(1234);
    expect(rows[0]?.detector).toBe('network');
  });

  it('treats a fragment difference as the same file', () => {
    const rows = consolidate([
      item({ url: 'https://cdn.example/a.jpg#one' }),
      item({ url: 'https://cdn.example/a.jpg#two' }),
    ]);
    expect(rows).toHaveLength(1);
  });

  it('keeps a different query string apart', () => {
    const rows = consolidate([
      item({ url: 'https://cdn.example/a.jpg?w=100' }),
      item({ url: 'https://cdn.example/a.jpg?w=200' }),
    ]);
    expect(rows).toHaveLength(2);
  });

  it('collapses a group into one row carrying the variants', () => {
    const rows = consolidate([
      item({
        url: 'https://cdn.example/low.mp4',
        groupId: 'post-1',
        bytes: 100,
        width: 640,
        height: 360,
      }),
      item({
        url: 'https://cdn.example/high.mp4',
        groupId: 'post-1',
        bytes: 900,
        width: 1920,
        height: 1080,
      }),
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.url).toBe('https://cdn.example/high.mp4');
    expect(rows[0]?.variants).toHaveLength(2);
  });

  it('prefers the higher bitrate when the renditions share their size', () => {
    const rows = consolidate([
      item({ url: 'https://cdn.example/low.mp4', groupId: 'post-1', bitrate: 256_000 }),
      item({ url: 'https://cdn.example/high.mp4', groupId: 'post-1', bitrate: 2_000_000 }),
    ]);
    expect(rows[0]?.url).toBe('https://cdn.example/high.mp4');
  });

  it('collapses the renditions of one picture into one row', () => {
    const rows = consolidate([
      item({ url: 'https://cdn.example/p/small/a.jpg' }),
      item({ url: 'https://cdn.example/p/large/a.jpg' }),
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.variants).toHaveLength(2);
  });

  it('leaves two different pictures apart even when one segment differs', () => {
    const rows = consolidate([
      item({ url: 'https://cdn.example/users/alice/avatar.jpg' }),
      item({ url: 'https://cdn.example/users/bob/avatar.jpg' }),
    ]);
    expect(rows).toHaveLength(2);
  });

  it('clears the protected flag when a later sighting proves the media is not', () => {
    const rows = consolidate([
      item({ protected: true, protectedReason: 'encrypted' }),
      item({ protected: false }),
    ]);
    expect(rows[0]?.protected).toBe(false);
    expect(rows[0]?.protectedReason).toBeUndefined();
  });
});

describe('rendition identity', () => {
  it('names a path that holds exactly one rendition segment', () => {
    expect(renditionIdentity('https://cdn.example/p/large/a.jpg')).toBe(
      'cdn.example/p/*/a.jpg',
    );
  });

  it('gives up when the path holds two of them', () => {
    expect(renditionIdentity('https://cdn.example/thumb/large/a.jpg')).toBeNull();
  });

  it('gives up when the path holds none of them', () => {
    expect(renditionIdentity('https://cdn.example/users/alice/a.jpg')).toBeNull();
  });

  it('gives up on a url it cannot parse', () => {
    expect(renditionIdentity('not a url')).toBeNull();
  });
});

describe('sorting', () => {
  const rows = [
    item({
      url: 'https://c.example/b.jpg',
      name: 'b',
      bytes: 10,
      width: 100,
      height: 100,
      foundAt: 2,
    }),
    item({
      url: 'https://c.example/a.jpg',
      name: 'a',
      bytes: 30,
      width: 200,
      height: 200,
      foundAt: 3,
    }),
  ];

  it('sorts by recency', () => {
    expect(sortItems(rows, 'recent')[0]?.url).toBe('https://c.example/a.jpg');
  });

  it('sorts by size', () => {
    expect(sortItems(rows, 'size')[0]?.url).toBe('https://c.example/a.jpg');
  });

  it('sorts by resolution', () => {
    expect(sortItems(rows, 'resolution')[0]?.url).toBe('https://c.example/a.jpg');
  });

  it('sorts by name', () => {
    expect(sortItems(rows, 'name')[0]?.name).toBe('a');
  });

  it('counts the bytes of a selection', () => {
    expect(totalBytes(rows)).toBe(40);
  });

  it('counts the pixels of a size', () => {
    expect(pixels({ width: 10, height: 20 })).toBe(200);
    expect(pixels({})).toBe(0);
  });
});

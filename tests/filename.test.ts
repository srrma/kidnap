import { describe, expect, it } from 'vitest';
import { buildFilename, DEFAULT_TEMPLATE } from '../src/core/filename';
import type { MediaItem } from '../src/core/types';

function item(overrides: Partial<MediaItem> = {}): MediaItem {
  return {
    id: '1:abc',
    url: 'https://cdn.example/photos/holiday.jpg',
    kind: 'image',
    detector: 'network',
    tabId: 1,
    foundAt: 1,
    mime: 'image/jpeg',
    ...overrides,
  };
}

describe('filename', () => {
  it('fills the template', () => {
    expect(buildFilename(item(), DEFAULT_TEMPLATE, '', 3)).toBe(
      'cdn.example-image-3-holiday.jpg',
    );
  });

  it('puts the folder in front', () => {
    expect(buildFilename(item(), '{name}.{ext}', 'holiday/2026', 1)).toBe(
      'holiday/2026/holiday.jpg',
    );
  });

  it('strips a folder that is only slashes', () => {
    expect(buildFilename(item(), '{name}.{ext}', '///', 1)).toBe('holiday.jpg');
  });

  it('replaces characters a filesystem would refuse', () => {
    const name = buildFilename(item({ name: 'a/b:c*d?e"f<g>h|i' }), '{name}.{ext}', '', 1);
    expect(name).toBe('a-b-c-d-e-f-g-h-i.jpg');
  });

  it('replaces a reserved device name but not a word that contains one', () => {
    expect(buildFilename(item({ name: 'con.jpg' }), '{name}.{ext}', '', 1)).toBe(
      'download.jpg',
    );
    expect(buildFilename(item({ name: 'report-con' }), '{name}.{ext}', '', 1)).toBe(
      'report-con.jpg',
    );
  });

  it('drops a trailing copy suffix so a reload does not accumulate one', () => {
    expect(buildFilename(item({ name: 'photo (2)' }), '{name}.{ext}', '', 1)).toBe('photo.jpg');
    expect(buildFilename(item({ name: 'photo (copy)' }), '{name}.{ext}', '', 1)).toBe(
      'photo.jpg',
    );
    expect(buildFilename(item({ name: 'photo_3' }), '{name}.{ext}', '', 1)).toBe('photo.jpg');
  });

  it('keeps a number that is part of the title', () => {
    expect(buildFilename(item({ name: 'Episode 2' }), '{name}.{ext}', '', 1)).toBe(
      'Episode 2.jpg',
    );
  });

  it('takes the extension from the mime when the url has none', () => {
    const name = buildFilename(
      item({ url: 'https://use.typekit.net/pf/tk/abc/n2/l', mime: 'font/woff2' }),
      '{name}.{ext}',
      '',
      1,
    );
    expect(name.endsWith('.woff2')).toBe(true);
  });

  it('falls back to a name it can save when there is nothing to use', () => {
    const name = buildFilename(
      item({ url: 'https://cdn.example/', name: '', mime: undefined }),
      '{name}.{ext}',
      '',
      1,
    );
    expect(name).toBe('download.bin');
  });

  it('keeps the length inside what a filesystem accepts', () => {
    const long = 'x'.repeat(400);
    const name = buildFilename(item({ name: long }), '{name}.{ext}', '', 1);
    expect(new TextEncoder().encode(name).length).toBeLessThanOrEqual(200);
  });
});

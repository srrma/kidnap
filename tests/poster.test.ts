import { describe, expect, it } from 'vitest';
import { posterSource } from '../src/panel/poster';

describe('where a poster comes from', () => {
  it('uses the poster an add-on already knows', () => {
    expect(
      posterSource({
        kind: 'video',
        thumbnail: 'https://cdn.example/poster.jpg',
      }),
    ).toBe('addon');
  });

  it('decodes a frame when the poster is the media itself', () => {
    expect(
      posterSource({
        kind: 'video',
        thumbnail: 'https://cdn.example/clip.mp4',
      }),
    ).toBe('frame');
  });

  it('keeps a badge for anything that is not a video', () => {
    expect(posterSource({ kind: 'image' })).toBe('badge');
    expect(posterSource({ kind: 'audio' })).toBe('badge');
  });

  it('keeps a badge for protected media', () => {
    expect(
      posterSource({
        kind: 'video',
        protected: true,
        thumbnail: 'https://cdn.example/poster.jpg',
      }),
    ).toBe('badge');
  });
});

import { describe, expect, it } from 'vitest';
import { isTrueType, ttfName } from '../src/core/font';

describe('the font helpers', () => {
  it('gives the saved file a .ttf name whatever it was called', () => {
    expect(ttfName('font.woff2')).toBe('font.ttf');
    expect(ttfName('font.ttf')).toBe('font.ttf');
    expect(ttfName('font')).toBe('font.ttf');
  });

  it('recognises a TrueType file by its version tag', () => {
    expect(isTrueType(new Uint8Array([0x00, 0x01, 0x00, 0x00, 0x00]))).toBe(true);
    expect(isTrueType(new Uint8Array([0x74, 0x72, 0x75, 0x65, 0x00]))).toBe(true);
    expect(isTrueType(new Uint8Array([0x77, 0x4f, 0x46, 0x32, 0x00]))).toBe(false);
  });

  it('rejects a file that is too short to be a font', () => {
    expect(isTrueType(new Uint8Array([0x00, 0x01]))).toBe(false);
  });
});

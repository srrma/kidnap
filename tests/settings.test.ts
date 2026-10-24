import { beforeEach, describe, expect, it } from 'vitest';
import { createChrome } from './helpers/chrome';

const chrome = createChrome();
const settings = await import('../src/store/settings');

beforeEach(async () => {
  await chrome.storage.sync.clear();
});

describe('settings', () => {
  it('starts from the defaults', async () => {
    expect(await settings.load()).toEqual(settings.DEFAULT_SETTINGS);
  });

  it('saves and reads back', async () => {
    const saved = await settings.save({ strictness: 'strict', folder: 'kidnap' });
    expect(saved.strictness).toBe('strict');
    expect(saved.folder).toBe('kidnap');
    expect((await settings.load()).strictness).toBe('strict');
  });

  it('clamps a value that is out of range', () => {
    expect(settings.coerce({ concurrency: 900 }).concurrency).toBe(12);
    expect(settings.coerce({ concurrency: 0 }).concurrency).toBe(1);
    expect(settings.coerce({ concurrency: 4.6 }).concurrency).toBe(5);
    expect(settings.coerce({ minImageBytes: -1 }).minImageBytes).toBe(0);
  });

  it('falls back when a value is not one of the allowed ones', () => {
    expect(settings.coerce({ strictness: 'nonsense' as never }).strictness).toBe('balanced');
    expect(settings.coerce({ sort: 'nonsense' as never }).sort).toBe('recent');
    expect(settings.coerce({ theme: 'nonsense' as never }).theme).toBe('system');
  });

  it('ignores a template that is not a usable string', () => {
    expect(settings.coerce({ filenameTemplate: '   ' }).filenameTemplate).toBe(
      settings.DEFAULT_SETTINGS.filenameTemplate,
    );
    expect(
      settings.coerce({ filenameTemplate: 'x'.repeat(400) }).filenameTemplate,
    ).toHaveLength(200);
  });

  it('trims the slashes off a folder', () => {
    expect(settings.coerce({ folder: '///a/b///' }).folder).toBe('a/b');
  });

  it('drops a host that is not a string', () => {
    expect(settings.coerce({ mutedHosts: ['a.com', 7 as never] }).mutedHosts).toEqual([
      'a.com',
    ]);
    expect(settings.coerce({ mutedHosts: 'a.com' as never }).mutedHosts).toEqual([]);
  });

  it('notices a change made in another context', async () => {
    let seen: string | null = null;
    settings.onChange((next) => {
      seen = next.sort;
    });
    await chrome.storage.sync.set({ 'kidnap:settings': { sort: 'name' } });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(seen).toBe('name');
  });
});

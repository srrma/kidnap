import { describe, expect, it } from 'vitest';
import { build, isMuted } from '../src/background/ingest';
import type { Settings } from '../src/core/types';
import { createChrome } from './helpers/chrome';

/* src/platform.ts binds the API at import time, so the fake has to exist
   before the module under test is imported. */
createChrome();
const { inspect } = await import('../src/background/sniff');

const SETTINGS: Settings = {
  filenameTemplate: '{site}-{kind}-{index}-{name}.{ext}',
  folder: '',
  concurrency: 5,
  autoScroll: false,
  minImageBytes: 0,
  strictness: 'balanced',
  sort: 'recent',
  theme: 'system',
  mutedHosts: [],
  userAddons: [],
};

function details(overrides: Partial<chrome.webRequest.OnHeadersReceivedDetails>) {
  return {
    tabId: 1,
    url: 'https://cdn.example/photo.jpg',
    responseHeaders: [{ name: 'Content-Type', value: 'image/jpeg' }],
    ...overrides,
  } as chrome.webRequest.OnHeadersReceivedDetails;
}

describe('the sniffer', () => {
  it('reports a media response', () => {
    const report = inspect(details({}), SETTINGS);
    expect(report?.url).toBe('https://cdn.example/photo.jpg');
    expect(report?.mime).toBe('image/jpeg');
    expect(report?.detector).toBe('network');
  });

  it('ignores a response that is neither media nor a known extension', () => {
    expect(
      inspect(details({ url: 'https://c.example/page', responseHeaders: [] }), SETTINGS),
    ).toBe(null);
  });

  it('ignores a request from a tab that does not exist', () => {
    expect(inspect(details({ tabId: -1 }), SETTINGS)).toBe(null);
  });

  it('ignores a muted host', () => {
    const settings = { ...SETTINGS, mutedHosts: ['cdn.example'] };
    expect(inspect(details({}), settings)).toBe(null);
  });

  it('marks an encrypted response as protected', () => {
    const report = inspect(
      details({
        url: 'https://cdn.example/manifest',
        responseHeaders: [{ name: 'Content-Type', value: 'application/vnd.ms-playready' }],
      }),
      SETTINGS,
    );
    expect(report?.protected).toBe(true);
    expect(report?.protectedReason).toBeTruthy();
  });

  it('reads the size and the file name out of the headers', () => {
    const report = inspect(
      details({
        responseHeaders: [
          { name: 'Content-Type', value: 'image/jpeg' },
          { name: 'Content-Length', value: '4096' },
          { name: 'Content-Disposition', value: 'attachment; filename="holiday.jpg"' },
        ],
      }),
      SETTINGS,
    );
    expect(report?.bytes).toBe(4096);
    expect(report?.name).toBe('holiday.jpg');
  });

  it('ignores a request the extension made itself', () => {
    /*
     * The panel shows a thumbnail of every image it lists, and the browser
     * fetches it like any other image. Taking that for a detection wrote a
     * second copy of the tab's media into the tab.
     */
    const report = inspect(details({ initiator: 'chrome-extension://fakeid' }), SETTINGS);
    expect(report).toBe(null);
  });

  it('keeps a request the page made', () => {
    const report = inspect(details({ initiator: 'https://c.example' }), SETTINGS);
    expect(report?.url).toBe('https://cdn.example/photo.jpg');
  });
});

describe('the ingest funnel', () => {
  it('turns a report into an item', () => {
    const item = build(
      { url: 'https://cdn.example/photo.jpg', detector: 'network', mime: 'image/jpeg' },
      1,
      SETTINGS,
      1000,
    );
    expect(item?.kind).toBe('image');
    expect(item?.tabId).toBe(1);
    expect(item?.foundAt).toBe(1000);
  });

  it('drops something that is not media at all', () => {
    expect(build({ url: 'https://c.example/page', detector: 'network' }, 1, SETTINGS)).toBe(
      null,
    );
  });

  it('keeps protected content even when it classifies as nothing', () => {
    const item = build(
      {
        url: 'https://c.example/license',
        detector: 'network',
        protected: true,
        protectedReason: 'Encrypted',
      },
      1,
      SETTINGS,
    );
    expect(item?.protected).toBe(true);
    expect(item?.kind).toBe('document');
  });

  it('calls a manifest a stream whatever its extension says', () => {
    const item = build(
      { url: 'https://cdn.example/live/index.m3u8', detector: 'network' },
      1,
      SETTINGS,
    );
    expect(item?.kind).toBe('stream');
  });

  it('calls a magnet a torrent, though nothing about it is a file', () => {
    const item = build(
      {
        url: 'magnet:?xt=urn:btih:ABCDEF0123456789ABCDEF0123456789ABCDEF01&dn=Some+Torrent',
        detector: 'dom',
      },
      1,
      SETTINGS,
    );
    expect(item?.kind).toBe('torrent');
    expect(item?.url.startsWith('magnet:')).toBe(true);
  });

  it('names a torrent file after its url', () => {
    const item = build(
      { url: 'https://cdn.example/fedora.iso.torrent', detector: 'network' },
      1,
      SETTINGS,
    );
    expect(item?.kind).toBe('torrent');
    expect(item?.name).toBe('fedora.iso.torrent');
  });

  it('applies the rewrite before it measures', () => {
    const item = build(
      { url: 'https://cdn.example/photo.jpg', detector: 'network' },
      1,
      SETTINGS,
      1000,
      (url) => `${url}?name=orig`,
    );
    expect(item?.url).toBe('https://cdn.example/photo.jpg?name=orig');
  });

  it('takes the dimensions from the url when the detector had none', () => {
    const item = build(
      { url: 'https://cdn.example/1920x1080.jpg', detector: 'network' },
      1,
      SETTINGS,
    );
    expect(item?.width).toBe(1920);
    expect(item?.height).toBe(1080);
  });

  it('mutes a host and every subdomain of it', () => {
    const settings = { ...SETTINGS, mutedHosts: ['example.com'] };
    expect(isMuted('https://example.com/a', settings)).toBe(true);
    expect(isMuted('https://www.example.com/a', settings)).toBe(true);
    expect(isMuted('https://cdn.example.com/a', settings)).toBe(true);
    expect(isMuted('https://notexample.com/a', settings)).toBe(false);
  });
});

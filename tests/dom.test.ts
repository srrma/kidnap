/**
 * @vitest-environment jsdom
 * @vitest-environment-options { "url": "https://example.test/" }
 */
import { describe, expect, it } from 'vitest';
import { readPage, scrape, sourcesFor } from '../src/content/dom';

function page(html: string): Document {
  document.documentElement.innerHTML = `<head><title>A page</title></head><body>${html}</body>`;
  return document;
}

describe('the DOM sweep', () => {
  it('finds an image and its size', () => {
    const doc = page('<img src="/photo.jpg" alt="a cat" width="800" height="600">');
    const { items } = scrape(doc, new Set());
    expect(items).toHaveLength(1);
    expect(items[0]?.url).toBe('https://example.test/photo.jpg');
    expect(items[0]?.alt).toBe('a cat');
    expect(items[0]?.width).toBe(800);
  });

  it('finds every candidate of a srcset', () => {
    const doc = page('<img src="/a.jpg" srcset="/small.jpg 320w, /large.jpg 1280w">');
    const { items } = scrape(doc, new Set());
    const urls = items.map((item) => item.url);
    expect(urls).toContain('https://example.test/small.jpg');
    expect(urls).toContain('https://example.test/large.jpg');
  });

  it('finds a lazy loaded image', () => {
    const doc = page('<img data-src="/lazy.jpg">');
    const { items } = scrape(doc, new Set());
    expect(items[0]?.url).toBe('https://example.test/lazy.jpg');
  });

  it('finds a video and its poster', () => {
    const doc = page('<video src="/clip.mp4" poster="/poster.jpg"></video>');
    const { items } = scrape(doc, new Set());
    const urls = items.map((item) => item.url);
    expect(urls).toContain('https://example.test/clip.mp4');
    expect(urls).toContain('https://example.test/poster.jpg');
  });

  it('finds a download link and ignores an ordinary one', () => {
    const doc = page('<a href="/report.pdf" download>report</a><a href="/about">about</a>');
    const { items } = scrape(doc, new Set());
    expect(items).toHaveLength(1);
    expect(items[0]?.url).toBe('https://example.test/report.pdf');
  });

  it('takes a magnet link as it stands, named by its dn', () => {
    const doc = page('<a href="magnet:?xt=urn:btih:ABC&dn=Some+Torrent">get</a>');
    const { items } = scrape(doc, new Set());
    expect(items).toHaveLength(1);
    expect(items[0]?.url.startsWith('magnet:')).toBe(true);
    expect(items[0]?.name).toBe('Some Torrent');
  });

  it('finds a torrent file link without a download attribute', () => {
    const doc = page('<a href="/fedora.iso.torrent">torrent</a>');
    const { items } = scrape(doc, new Set());
    expect(items).toHaveLength(1);
    expect(items[0]?.url).toBe('https://example.test/fedora.iso.torrent');
  });

  it('finds a social image in a meta tag', () => {
    const doc = page('');
    doc.head.insertAdjacentHTML('beforeend', '<meta property="og:image" content="/share.jpg">');
    const { items } = scrape(doc, new Set());
    expect(items[0]?.url).toBe('https://example.test/share.jpg');
  });

  it('does not report the same url twice', () => {
    const doc = page('<img src="/a.jpg"><img src="/a.jpg">');
    const { items } = scrape(doc, new Set());
    expect(items).toHaveLength(1);
  });

  it('does not report a url that was already sent', () => {
    const doc = page('<img src="/a.jpg">');
    const seen = new Set(['https://example.test/a.jpg']);
    const { items } = scrape(doc, seen);
    expect(items).toHaveLength(0);
  });

  it('ignores a data url', () => {
    const doc = page('<img src="data:image/png;base64,AA">');
    const { items } = scrape(doc, new Set());
    expect(items).toHaveLength(0);
  });

  it('reads the page around the media', () => {
    const doc = page('');
    doc.head.insertAdjacentHTML(
      'beforeend',
      '<meta name="description" content="A page"><meta property="og:image" content="/share.jpg">',
    );
    const context = readPage(doc);
    expect(context.title).toBe('A page');
    expect(context.description).toBe('A page');
    expect(context.image).toBe('https://example.test/share.jpg');
  });
});

describe('the picker sources', () => {
  it('gives the same urls the scrape would give', () => {
    const doc = page('<img src="/a.jpg" srcset="/b.jpg 320w">');
    const element = doc.querySelector('img') as Element;
    const urls = sourcesFor(element);
    expect(urls).toContain('https://example.test/a.jpg');
    expect(urls).toContain('https://example.test/b.jpg');
  });

  it('gives nothing for an element that carries no media', () => {
    const doc = page('<p>text</p>');
    const element = doc.querySelector('p') as Element;
    expect(sourcesFor(element)).toEqual([]);
  });
});

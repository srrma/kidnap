import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BUILTIN_ADDONS } from '../src/addons/builtin';
import { AddonRegistry, applyRewrite, validateAddon } from '../src/addons/engine';

function fixture(name: string): unknown {
  return JSON.parse(readFileSync(resolve(import.meta.dirname, 'fixtures', name), 'utf8'));
}

const registry = new AddonRegistry(BUILTIN_ADDONS);

describe('the registry', () => {
  it('claims a request by host and path', () => {
    expect(registry.handles('https://x.com/i/api/graphql')).toBe(true);
    expect(registry.handles('https://x.com/other/thing')).toBe(false);
    expect(registry.handles('https://example.com/i/api/graphql')).toBe(false);
  });

  it('watches every path on a host when the add-on names none', () => {
    const registry = new AddonRegistry([
      {
        id: 'any',
        name: 'Any',
        hosts: ['example.com'],
        rules: [{ at: 'a', media: { url: 'b' } }],
      },
    ]);
    expect(registry.handles('https://example.com/whatever')).toBe(true);
  });

  it('lets a user add-on replace the built-in with the same id', () => {
    const registry = new AddonRegistry(BUILTIN_ADDONS);
    const before = registry.size;
    registry.add({ id: 'x', name: 'Mine', hosts: ['x.com'], rules: [] });
    expect(registry.size).toBe(before);
    expect(registry.list().find((spec) => spec.id === 'x')?.name).toBe('Mine');
  });

  it('lists the markers an embedded add-on needs', () => {
    expect(registry.documentMarkers()).toContain('{"family":{"slug":"');
  });
});

describe('rewrites', () => {
  it('sets and removes query parameters', () => {
    const url = applyRewrite('https://cdn.example/a.jpg?name=small&x=1', [
      { host: 'cdn.example', setParams: { name: 'orig' }, removeParams: ['x'] },
    ]);
    expect(url).toBe('https://cdn.example/a.jpg?name=orig');
  });

  it('leaves a url on another host alone', () => {
    const url = 'https://other.example/a.jpg?name=small';
    expect(applyRewrite(url, [{ host: 'cdn.example', setParams: { name: 'orig' } }])).toBe(url);
  });

  it('applies to every url, not only the ones a rule produced', () => {
    const registry = new AddonRegistry([
      {
        id: 'upgrader',
        name: 'Upgrader',
        hosts: ['example.com'],
        rewrite: [{ host: 'cdn.example', setParams: { name: 'orig' } }],
        rules: [{ at: 'a', media: { url: 'b' } }],
      },
    ]);
    expect(registry.rewrite('https://cdn.example/a.jpg')).toBe(
      'https://cdn.example/a.jpg?name=orig',
    );
  });
});

describe('validation', () => {
  it('accepts a well formed add-on', () => {
    const result = validateAddon({
      id: 'x',
      name: 'X',
      hosts: ['x.com'],
      rules: [{ at: 'a', media: { url: 'b' } }],
    });
    expect(result.ok).toBe(true);
  });

  it('rejects an add-on that could not work', () => {
    expect(validateAddon(null).ok).toBe(false);
    expect(validateAddon({ name: 'x', hosts: ['x.com'], rules: [] }).ok).toBe(false);
    expect(validateAddon({ id: 'x', hosts: [], rules: [] }).ok).toBe(false);
    expect(validateAddon({ id: 'x', name: 'x', hosts: ['x.com'], rules: [] }).ok).toBe(false);
  });

  it('rejects a rule whose url cannot be resolved', () => {
    const result = validateAddon({
      id: 'x',
      name: 'X',
      hosts: ['x.com'],
      rules: [{ at: 'a', media: { url: { template: 'https://c/{missing}', values: {} } } }],
    });
    expect(result.ok).toBe(false);
  });

  it('rejects a rewrite that would throw when applied', () => {
    const result = validateAddon({
      id: 'x',
      name: 'X',
      hosts: ['x.com'],
      rewrite: [{ host: 'cdn.example', setParams: { a: 1 } }],
      rules: [{ at: 'a', media: { url: 'b' } }],
    });
    expect(result.ok).toBe(false);
  });
});

describe('the built-in add-ons', () => {
  it('every add-on has an id, a name, hosts and rules', () => {
    for (const spec of BUILTIN_ADDONS) {
      expect(spec.id).toBeTruthy();
      expect(spec.name).toBeTruthy();
      expect(spec.hosts.length).toBeGreaterThan(0);
      expect(spec.rules.length).toBeGreaterThan(0);
    }
  });

  it('every rule has a path and a url', () => {
    for (const spec of BUILTIN_ADDONS) {
      for (const rule of spec.rules) {
        expect(rule.at).toBeTruthy();
        expect(rule.media.url).toBeTruthy();
      }
    }
  });

  it('every add-on validates under the engine that will load it', () => {
    for (const spec of BUILTIN_ADDONS) {
      expect(validateAddon(spec).ok).toBe(true);
    }
  });

  it('extracts the media of a tweet opened directly', () => {
    const items = registry.extract('https://x.com/i/api/graphql', fixture('x-status.json'), 1);
    expect(items.length).toBeGreaterThan(0);
    const video = items.find((item) => item.kind === 'video');
    expect(video?.url).toContain('video.twimg.com');
    expect(video?.author).toBe('Example Sport');
    expect(video?.caption).toBe('a short clip from the match');
    expect(video?.pageUrl).toBe('https://x.com/i/status/1750000000000000000');
    expect(video?.duration).toBe(7.4);
  });

  it('extracts the media of a photo tweet', () => {
    const items = registry.extract(
      'https://x.com/i/api/graphql',
      fixture('x-photo-status.json'),
      1,
    );
    expect(items).toHaveLength(1);
    expect(items[0]?.kind).toBe('image');
    expect(items[0]?.alt).toBe('a scanned index card');
    expect(items[0]?.author).toBe('Archive Desk');
  });

  it('extracts the media of a home timeline, where it sits inside the tweet', () => {
    const items = registry.extract(
      'https://x.com/i/api/graphql',
      fixture('x-home-timeline.json'),
      1,
    );
    expect(items.length).toBeGreaterThan(0);
    expect(items.every((item) => item.author === 'sample name')).toBe(true);
    expect(items.every((item) => item.caption === 'sample tweet text')).toBe(true);
  });

  it('groups the renditions of one tweet into one row', () => {
    const items = registry.extract('https://x.com/i/api/graphql', fixture('x-status.json'), 1);
    const groups = new Set(items.map((item) => item.groupId));
    expect(groups.size).toBe(1);
  });

  it('extracts a quoted tweet as its own post', () => {
    const items = registry.extract(
      'https://x.com/i/api/graphql',
      fixture('x-bookmarks.json'),
      1,
    );
    const posts = new Set(items.map((item) => item.pageUrl));
    expect(posts.size).toBeGreaterThan(1);
  });

  it('extracts the media of a conversation', () => {
    const items = registry.extract('https://x.com/i/api/graphql', fixture('x-thread.json'), 1);
    expect(items.length).toBeGreaterThan(0);
    expect(items[0]?.author).toBe('Timeline Person');
  });

  it('extracts a profile timeline', () => {
    const items = registry.extract(
      'https://x.com/i/api/graphql',
      fixture('x-user-timeline.json'),
      1,
    );
    expect(items.length).toBeGreaterThan(0);
    expect(items[0]?.author).toBe('sample name');
  });

  it('extracts the media of an Instagram feed, and the carousel inside it', () => {
    const items = registry.extract(
      'https://www.instagram.com/graphql/query',
      fixture('instagram-feed.json'),
      1,
    );
    expect(items.length).toBeGreaterThan(0);
    expect(items.every((item) => item.author === 'sample user')).toBe(true);
    expect(items.some((item) => item.pageUrl?.includes('/p/SAMPLECODE'))).toBe(true);
    expect(items.some((item) => item.kind === 'video')).toBe(true);
  });

  it('extracts the media of an Instagram explore page', () => {
    const items = registry.extract(
      'https://www.instagram.com/discover/web/explore_grid/',
      fixture('instagram-explore.json'),
      1,
    );
    expect(items.length).toBeGreaterThan(0);
  });

  it('extracts a TikTok video', () => {
    const items = registry.extract(
      'https://www.tiktok.com/api/item/detail/',
      fixture('tiktok-item.json'),
      1,
    );
    expect(items).toHaveLength(1);
    expect(items[0]?.kind).toBe('video');
    expect(items[0]?.author).toBe('example.chef');
    expect(items[0]?.duration).toBe(14);
    expect(items[0]?.pageUrl).toBe(
      'https://www.tiktok.com/@example.chef/video/7400000000000000000',
    );
  });

  it('extracts a TikTok video from the feed, where the address is a string', () => {
    const items = registry.extract(
      'https://www.tiktok.com/api/prefetch-explore-item-list/',
      fixture('tiktok-feed.json'),
      1,
    );
    expect(items).toHaveLength(3);
    expect(items[0]?.kind).toBe('video');
    expect(items[0]?.url).toContain('v16-webapp.tiktok.com');
    expect(items[0]?.author).toBe('imeyhou');
    expect(items[0]?.caption).toBe('kek kuda');
    expect(items[0]?.pageUrl).toBe('https://www.tiktok.com/@imeyhou/video/7696513215093558546');
  });

  it('extracts a TikTok video from the item detail, where the address is a list', () => {
    const items = registry.extract(
      'https://www.tiktok.com/api/item/detail/',
      fixture('tiktok-item.json'),
      1,
    );
    expect(items[0]?.url).toContain('v16-webapp.tiktok.com');
  });

  it('extracts the images of an Imgur gallery', () => {
    const items = registry.extract(
      'https://api.imgur.com/3/gallery/one',
      fixture('imgur-gallery.json'),
      1,
    );
    expect(items).toHaveLength(2);
    expect(items[0]?.url).toBe('https://i.imgur.com/one.jpg');
    expect(items[0]?.author).toBe('example');
    expect(items[0]?.pageUrl).toBe('https://imgur.com/Xy9zK2p');
  });

  it('extracts the posts of an Imgur feed', () => {
    const items = registry.extract(
      'https://api.imgur.com/3/tags',
      fixture('imgur-feed.json'),
      1,
    );
    /*
     * Two of the three posts. The third one points at a page rather than at a
     * file, and a page is not media.
     */
    expect(items).toHaveLength(2);
    expect(items[0]?.url).toBe('https://i.imgur.com/2w2AkVl.mp4');
    expect(items[0]?.kind).toBe('video');
    expect(items[0]?.author).toBe('indomitablecheekbone');
    expect(items[0]?.pageUrl).toBe('https://imgur.com/2w2AkVl');
  });

  it('extracts a Behance cover from the feed and from the search', () => {
    for (const name of ['behance-feed.json', 'behance-search.json']) {
      const items = registry.extract('https://api.behance.net/v3/graphql', fixture(name), 1);
      expect(items.length).toBeGreaterThan(0);
      expect(items[0]?.kind).toBe('image');
      expect(items[0]?.author).toBe('sample_creator');
      expect(items[0]?.pageUrl).toContain('behance.net/gallery/');
    }
  });

  it('extracts a Pinterest pin from the home feed and from the search', () => {
    for (const name of ['pinterest-home.json', 'pinterest-search.json']) {
      const items = registry.extract(
        'https://www.pinterest.com/resource/BaseFeedResource/get/',
        fixture(name),
        1,
      );
      expect(items.length).toBeGreaterThan(0);
      expect(items[0]?.url).toContain('i.pinimg.com/originals/');
      expect(items[0]?.author).toBe('sample_user');
      expect(items[0]?.pageUrl).toContain('pinterest.com/pin/');
    }
  });

  it('extracts a Bluesky image and a Bluesky stream', () => {
    const items = registry.extract(
      'https://public.api.bsky.app/xrpc/app.bsky.feed.getTimeline',
      fixture('bsky-feed.json'),
      1,
    );
    expect(items.length).toBeGreaterThan(0);
    const image = items.find((item) => item.kind === 'image');
    expect(image?.url).toContain('cdn.bsky.app/img/feed_fullsize/');
    expect(image?.pageUrl).toContain('https://bsky.app/profile/');
    const stream = items.find((item) => item.kind === 'stream');
    expect(stream?.url).toContain('.m3u8');
  });

  it('reads a font family out of the page it is rendered into', () => {
    const compact = JSON.stringify(fixture('adobe-font-family.json'));
    const page = `<script>${compact}</script>`;
    const items = registry.extractText('https://fonts.adobe.com/fonts/roboto', page, 1);
    expect(items.length).toBeGreaterThan(0);
    expect(items[0]?.kind).toBe('font');
    expect(items[0]?.url).toContain('use.typekit.net/pf/tk/');
    expect(items[0]?.name).toBe('Roboto Thin');
    expect(items[0]?.author).toBe('David Berlow');
    expect(items[0]?.pageUrl).toBe('https://fonts.adobe.com/fonts/roboto');
  });

  it('reads a font collection out of the page it is rendered into', () => {
    const compact = JSON.stringify(fixture('adobe-font-collection.json'));
    const page = `<script>${compact}</script>`;
    const items = registry.extractText('https://fonts.adobe.com/collections/laced-up', page, 1);
    expect(items.length).toBeGreaterThan(0);
    expect(items[0]?.kind).toBe('font');
    expect(items[0]?.author).toBe('The Adobe Type Team');
  });

  it('ignores a page that does not carry the marker', () => {
    const page = '<script>not the payload at all</script>';
    expect(registry.extractText('https://fonts.adobe.com/fonts/roboto', page, 1)).toHaveLength(
      0,
    );
  });
});

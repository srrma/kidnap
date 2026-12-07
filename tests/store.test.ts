import { beforeEach, describe, expect, it } from 'vitest';
import type { MediaItem } from '../src/core/types';
import { createChrome } from './helpers/chrome';

/* src/platform.ts binds the API at import time, so the fake must exist first. */
const chrome = createChrome();
const store = await import('../src/store/tab');

function item(url: string, extra: Partial<MediaItem> = {}): Omit<MediaItem, 'id'> {
  return {
    url,
    kind: 'image',
    detector: 'network',
    tabId: 1,
    mime: 'image/jpeg',
    foundAt: 1_750_000_000_000,
    ...extra,
  };
}

beforeEach(async () => {
  /* clear() drops the in-memory dedupe cache too, which a raw storage clear
     would leave behind and make the next test see stale hashes. */
  await store.clear(1);
  await store.clear(2);
  await chrome.storage.session.clear();
});

describe('the tab store', () => {
  it('stores and reads an item back', async () => {
    expect(await store.add(1, item('https://c.example/a.jpg'))).toBe(true);
    const items = await store.list(1);
    expect(items).toHaveLength(1);
    expect(items[0]?.url).toBe('https://c.example/a.jpg');
    expect(items[0]?.id).toBe(store.itemId(1, 'https://c.example/a.jpg'));
  });

  it('dedupes the same url from two detectors', async () => {
    expect(await store.add(1, item('https://c.example/a.jpg', { detector: 'network' }))).toBe(
      true,
    );
    expect(
      await store.add(1, item('https://c.example/a.jpg', { detector: 'dom', alt: 'a cat' })),
    ).toBe(false);
    expect(await store.list(1)).toHaveLength(1);
  });

  it('treats a fragment difference as the same url', async () => {
    await store.add(1, item('https://c.example/a.jpg#one'));
    expect(await store.add(1, item('https://c.example/a.jpg#two'))).toBe(false);
  });

  it('keeps a different query string as a different item', async () => {
    await store.add(1, item('https://c.example/a.jpg?w=100'));
    expect(await store.add(1, item('https://c.example/a.jpg?w=200'))).toBe(true);
    expect(await store.list(1)).toHaveLength(2);
  });

  it('does not lose items when many detectors report at once', async () => {
    const urls = Array.from({ length: 200 }, (_, i) => `https://c.example/${i}.jpg`);
    const added = await Promise.all(urls.map((url) => store.add(1, item(url))));
    expect(added.filter(Boolean)).toHaveLength(200);
    expect(await store.list(1)).toHaveLength(200);
  });

  it('collapses concurrent duplicates into one', async () => {
    const results = await Promise.all([
      store.add(1, item('https://c.example/same.jpg')),
      store.add(1, item('https://c.example/same.jpg')),
      store.add(1, item('https://c.example/same.jpg')),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await store.list(1)).toHaveLength(1);
  });

  it('writes far fewer times than it stores items', async () => {
    let writes = 0;
    const original = chrome.storage.session.set.bind(chrome.storage.session);
    chrome.storage.session.set = async (values: Record<string, unknown>) => {
      writes += 1;
      return original(values);
    };
    try {
      for (let i = 0; i < 300; i += 1) await store.add(1, item(`https://c.example/${i}.jpg`));
      await store.settle(1);
      expect(await store.list(1)).toHaveLength(300);
      /* Two writes per flush regardless of batch size, not one per item. */
      expect(writes).toBeLessThanOrEqual(6);
    } finally {
      chrome.storage.session.set = original;
    }
  });

  it('keeps tabs apart', async () => {
    await store.add(1, item('https://c.example/a.jpg', { tabId: 1 }));
    await store.add(2, item('https://c.example/a.jpg', { tabId: 2 }));
    expect(await store.list(1)).toHaveLength(1);
    expect(await store.list(2)).toHaveLength(1);
    await store.clear(1);
    expect(await store.list(1)).toHaveLength(0);
    expect(await store.list(2)).toHaveLength(1);
  });

  it('clears every key a tab owned', async () => {
    await store.add(1, item('https://c.example/a.jpg'));
    await store.writeJobs(1, { direct: [], streams: [] });
    await store.clear(1);
    expect(await store.count(1)).toBe(0);
    const all = await chrome.storage.session.get(null);
    expect(Object.keys(all)).toHaveLength(0);
  });

  it('patches without discarding fields another detector supplied', async () => {
    await store.add(1, item('https://c.example/a.jpg', { alt: 'from the dom' }));
    const hash = store.hashOf('https://c.example/a.jpg');
    await store.patch(1, hash, { bytes: 1234, alt: undefined });
    const [row] = await store.list(1);
    expect(row?.bytes).toBe(1234);
    expect(row?.alt).toBe('from the dom');
  });

  it('ignores a patch for an item that is gone', async () => {
    await expect(store.patch(1, 'nope', { bytes: 1 })).resolves.toBeUndefined();
  });

  it('keeps an item whose write was rejected rather than losing it', async () => {
    const url = 'https://c.example/quota.jpg';
    await store.add(1, item(url));
    chrome.failNextWrite();
    await store.settle(1);

    /*
     * The batch left the pending map before the write was attempted, so a
     * rejected write dropped it for good: the hash was already in the dedupe
     * set, so it could never be added again and never showed up in the list.
     */
    await store.settle(1);
    expect(await store.count(1)).toBe(1);
  });

  it('lets a rejected item be added again once the write succeeds', async () => {
    const url = 'https://c.example/retry.jpg';
    chrome.failNextWrite();
    await store.add(1, item(url));
    await store.settle(1);

    /* Without the hash going back with the item, this was refused forever. */
    expect(await store.add(1, item(url))).toBe(true);
    expect(await store.count(1)).toBe(1);
  });

  it('refuses items past the cap instead of overrunning the shared quota', async () => {
    for (let i = 0; i < 2000; i += 1) await store.add(1, item(`https://c.example/${i}.jpg`));
    expect(await store.add(1, item('https://c.example/over.jpg'))).toBe(false);
    expect(await store.count(1)).toBe(2000);
  });
});

describe('jobs', () => {
  it('round trips and prunes terminal jobs', async () => {
    const direct = Array.from({ length: 40 }, (_, i) => ({
      id: `d${i}`,
      itemId: `i${i}`,
      url: 'https://c.example/a.jpg',
      filename: 'a.jpg',
      kind: 'image' as const,
      state: i < 35 ? ('done' as const) : ('queued' as const),
    }));
    const pruned = store.pruneJobs({ direct, streams: [] });
    expect(pruned.direct).toHaveLength(25);
    expect(pruned.direct.filter((job) => job.state === 'queued')).toHaveLength(5);
    expect(pruned.direct.at(-1)?.state).toBe('done');
  });

  it('returns an empty shape for a tab with no jobs', async () => {
    expect(await store.jobs(99)).toEqual({ direct: [], streams: [] });
  });

  it('keeps a running stream job after its tab is cleared', async () => {
    const stream = {
      id: 's1',
      itemId: 'i1',
      url: 'https://c.example/master.m3u8',
      filename: 'master.mp4',
      kind: 'hls' as const,
      state: 'fetching' as const,
      progress: 0.4,
    };
    await store.writeJobs(1, { direct: [], streams: [stream] });
    await store.clear(1);

    /*
     * The assembly runs on past the tab being closed and delivers its result
     * by looking this record up, so dropping it discarded a finished file
     * without a word.
     */
    expect((await store.jobs(1)).streams).toEqual([stream]);
  });

  it('keeps a live stream job only where an assembler can outlive the tab', () => {
    const stream = {
      id: 's1',
      itemId: 'i1',
      url: 'https://c.example/master.m3u8',
      filename: 'master.mp4',
      kind: 'hls' as const,
      state: 'fetching' as const,
      progress: 0.4,
    };
    const jobs = { direct: [], streams: [stream] };

    /*
     * Without an offscreen document the assembler lived in the panel and died
     * with it, so the job can never report; keeping it would be a row that
     * hangs until the tab navigates.
     */
    expect(store.keepLiveJobs(jobs, true).streams).toEqual([stream]);
    expect(store.keepLiveJobs(jobs, false)).toEqual({ direct: [], streams: [] });
  });

  it('drops a finished stream job so closed tabs leave no keys behind', async () => {
    await store.writeJobs(1, {
      direct: [],
      streams: [
        {
          id: 's1',
          itemId: 'i1',
          url: 'https://c.example/master.m3u8',
          filename: 'master.mp4',
          kind: 'hls',
          state: 'done',
          progress: 1,
        },
      ],
    });
    await store.clear(1);
    expect(await store.jobs(1)).toEqual({ direct: [], streams: [] });
    const all = await chrome.storage.session.get(null);
    expect(Object.keys(all)).toHaveLength(0);
  });
});

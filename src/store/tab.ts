/**
 * Where detected media lives.
 *
 * One array per tab, rewritten on every single detection, is quadratic in
 * bytes for a linear amount of work. This store is also the most
 * concurrency-sensitive file in the extension, since the network sniffer, the
 * DOM sweeper, the page hook and the context menu all write at once.
 *
 * The shape here fixes both. Each item is its own key, written once and never
 * rewritten. A per-tab index holds the hashes and is flushed on a short timer,
 * so a burst of five hundred detections becomes a handful of writes instead of
 * five hundred. Reads are two round trips no matter how large the tab is: one
 * for the index, one for the items it names.
 *
 * Every mutation goes through here. A read-modify-write done anywhere else
 * would race with a detector and silently drop an item.
 */

import { hash64 } from '../core/hash';
import type { MediaItem, TabJobs } from '../core/types';
import { canonical } from '../core/url';
import { api, supportsOffscreen } from '../platform';

const ITEM = 'm';
const INDEX = 'x';
const JOBS = 'j';
const SEP = ':';

function itemKey(tabId: number, hash: string): string {
  return `${ITEM}${SEP}${tabId}${SEP}${hash}`;
}

function indexKey(tabId: number): string {
  return `${INDEX}${SEP}${tabId}`;
}

function jobsKey(tabId: number): string {
  return `${JOBS}${SEP}${tabId}`;
}

/** How long to sit on pending writes before flushing them as one batch. */
const FLUSH_MS = 150;

/**
 * A cap on one tab's items. storage.session is a fixed budget shared by every
 * tab, so an unbounded tab eventually fails its own writes and becomes
 * unusable. It also bounds what the panel has to render, since it draws the
 * whole list at once.
 */
const MAX_ITEMS = 2000;

/**
 * Reads a key back out of storage.session.
 *
 * The storage area is untyped, so this is the one place where a value written
 * by us is claimed to be the shape we wrote. Every other read goes through here.
 */
function read<T>(stored: Record<string, unknown>, key: string, fallback: T): T {
  const value = stored[key];
  return value === undefined ? fallback : (value as T);
}

function indexOf(stored: Record<string, unknown>, tabId: number): string[] {
  return read(stored, indexKey(tabId), []);
}

interface Pending {
  items: Map<string, MediaItem>;
  timer: ReturnType<typeof setTimeout> | null;
  flushing: Promise<void> | null;
}

const pendingByTab = new Map<number, Pending>();
const hashesByTab = new Map<number, Set<string>>();
const queueByTab = new Map<number, Promise<unknown>>();

export function itemId(tabId: number, url: string): string {
  return `${tabId}${SEP}${hash64(canonical(url))}`;
}

export function hashOf(url: string): string {
  return hash64(canonical(url));
}

function pendingFor(tabId: number): Pending {
  let pending = pendingByTab.get(tabId);
  if (!pending) {
    pending = { items: new Map(), timer: null, flushing: null };
    pendingByTab.set(tabId, pending);
  }
  return pending;
}

/**
 * Serialises every operation on one tab. Two detectors reporting the same
 * image at the same moment must not both read the index, both decide it is
 * new, and both append.
 */
function serialise<T>(tabId: number, work: () => Promise<T>): Promise<T> {
  const previous = queueByTab.get(tabId) ?? Promise.resolve();
  const next = previous.then(work, work);
  queueByTab.set(
    tabId,
    next.catch(() => undefined),
  );
  return next;
}

/** Hydrates the dedupe set once per tab, then keeps it in step with writes. */
async function knownHashes(tabId: number): Promise<Set<string>> {
  const known = hashesByTab.get(tabId);
  if (known) return known;
  const stored = await api.storage.session.get(indexKey(tabId));
  const list = indexOf(stored, tabId);
  const hydrated = new Set(list);
  hashesByTab.set(tabId, hydrated);
  return hydrated;
}

/**
 * Records an item. Returns true when it was not already present, which is the
 * only signal the badge and the interface need.
 *
 * False also covers an item refused because the tab is at its cap. The item is
 * not stored and is not counted, so the badge stays true to what the list
 * holds.
 */
export function add(tabId: number, partial: Omit<MediaItem, 'id'>): Promise<boolean> {
  return serialise(tabId, async () => {
    const known = await knownHashes(tabId);
    const hash = hash64(canonical(partial.url));
    if (known.has(hash)) return false;
    if (known.size >= MAX_ITEMS) return false;

    const item: MediaItem = { ...partial, id: `${tabId}${SEP}${hash}` };
    known.add(hash);

    const pending = pendingFor(tabId);
    pending.items.set(hash, item);
    schedule(tabId);
    return true;
  });
}

function schedule(tabId: number): void {
  const pending = pendingFor(tabId);
  if (pending.timer !== null) return;
  pending.timer = setTimeout(() => {
    pending.timer = null;
    void serialise(tabId, () => flushNow(tabId));
  }, FLUSH_MS);
}

/**
 * Writes the pending batch: one call for the items, one for the index.
 *
 * The body runs on the tab's queue rather than inside it, because it can be
 * asked to run again while items are still arriving. Anything that needs a
 * flush queues behind it instead of calling it from within the queue.
 */
async function flushNow(tabId: number): Promise<void> {
  const pending = pendingFor(tabId);
  if (pending.timer !== null) {
    clearTimeout(pending.timer);
    pending.timer = null;
  }
  if (pending.flushing) {
    await pending.flushing;
    if (pending.items.size > 0) return flushNow(tabId);
    return;
  }
  if (pending.items.size === 0) return;

  const batch = new Map(pending.items);
  pending.items.clear();

  pending.flushing = (async () => {
    const keys: Record<string, MediaItem> = {};
    for (const [hash, item] of batch) keys[itemKey(tabId, hash)] = item;
    await api.storage.session.set(keys);

    const stored = await api.storage.session.get(indexKey(tabId));
    const existing = indexOf(stored, tabId);
    await api.storage.session.set({ [indexKey(tabId)]: [...existing, ...batch.keys()] });
  })();

  try {
    await pending.flushing;
  } catch {
    /*
     * The batch left the pending map before the write was attempted, so a
     * rejected write lost those items permanently: their hashes were already
     * in the dedupe set, so they could never be added again and never showed
     * up in the list either. They go back into the queue, dedupe set included,
     * so the next flush writes them rather than the tab quietly losing them.
     */
    const known = hashesByTab.get(tabId);
    for (const [hash, item] of batch) {
      if (!pending.items.has(hash)) pending.items.set(hash, item);
      known?.delete(hash);
    }
  } finally {
    pending.flushing = null;
  }
}

/** Forces pending writes out, so a reader in another context can see them. */
export function settle(tabId?: number): Promise<void> {
  if (tabId !== undefined) return serialise(tabId, () => flushNow(tabId));
  return Promise.all(
    [...pendingByTab.keys()].map((id) => serialise(id, () => flushNow(id))),
  ).then(() => undefined);
}

export async function list(tabId: number): Promise<MediaItem[]> {
  await settle(tabId);
  const index = await api.storage.session.get(indexKey(tabId));
  const hashes = indexOf(index, tabId);
  if (hashes.length === 0) return [];

  const stored = await api.storage.session.get(hashes.map((hash) => itemKey(tabId, hash)));
  const items: MediaItem[] = [];
  for (const hash of hashes) {
    const item = stored[itemKey(tabId, hash)] as MediaItem | undefined;
    if (item) items.push(item);
  }
  return items;
}

export async function count(tabId: number): Promise<number> {
  await settle(tabId);
  const index = await api.storage.session.get(indexKey(tabId));
  return indexOf(index, tabId).length;
}

/**
 * Applies a change to one item. Only fields the detector actually improves are
 * written, so a re-report never blanks out metadata another channel supplied.
 */
export function patch(tabId: number, hash: string, changes: Partial<MediaItem>): Promise<void> {
  return serialise(tabId, async () => {
    await flushNow(tabId);
    const key = itemKey(tabId, hash);
    const stored = await api.storage.session.get(key);
    const current = stored[key] as MediaItem | undefined;
    if (!current) return;

    const next: MediaItem = { ...current };
    for (const [field, value] of Object.entries(changes)) {
      if (value === undefined || value === '') continue;
      (next as unknown as Record<string, unknown>)[field] = value;
    }
    await api.storage.session.set({ [key]: next });
  });
}

export function clear(tabId: number): Promise<void> {
  return serialise(tabId, async () => {
    const pending = pendingFor(tabId);
    if (pending.timer !== null) {
      clearTimeout(pending.timer);
      pending.timer = null;
    }
    pending.items.clear();
    await pending.flushing;
    const index = await api.storage.session.get(indexKey(tabId));
    const hashes = indexOf(index, tabId);
    const keys = [indexKey(tabId), ...hashes.map((hash) => itemKey(tabId, hash))];

    /*
     * A stream assembly keeps running in the offscreen document after the tab
     * is gone and delivers its result by looking this key up, so deleting it
     * threw away a file that had already been assembled. Only the jobs that
     * can still report back are kept; the rest described items that no longer
     * exist, and keeping them would leave a key behind for every closed tab.
     */
    const stored = await api.storage.session.get(jobsKey(tabId));
    const survivors = keepLiveJobs(
      read(stored, jobsKey(tabId), emptyJobs),
      supportsOffscreen(),
    );
    if (survivors.streams.length === 0) {
      await api.storage.session.remove(jobsKey(tabId));
    } else {
      await api.storage.session.set({ [jobsKey(tabId)]: survivors });
    }

    await api.storage.session.remove(keys);
    hashesByTab.delete(tabId);
    pendingByTab.delete(tabId);
    queueByTab.delete(tabId);
  });
}

/**
 * The jobs that can still deliver a result after their tab is gone. A stream
 * job is kept only where an assembler can outlive the tab: without an
 * offscreen document, closing the panel killed the assembler, so the job can
 * never report and is only a row that hangs.
 */
export function keepLiveJobs(value: TabJobs, offscreen: boolean): TabJobs {
  const terminal = (job: { state: string }) =>
    job.state === 'done' || job.state === 'failed' || job.state === 'canceled';
  return {
    direct: [],
    streams: offscreen ? value.streams.filter((job) => !terminal(job)) : [],
  };
}

/* Jobs live beside the items under their own key, so a media update never
   has to read and rewrite the download queue. */

const emptyJobs: TabJobs = { direct: [], streams: [] };

export async function jobs(tabId: number): Promise<TabJobs> {
  const stored = await api.storage.session.get(jobsKey(tabId));
  return read(stored, jobsKey(tabId), emptyJobs);
}

export function writeJobs(tabId: number, value: TabJobs): Promise<void> {
  return serialise(tabId, async () => {
    await api.storage.session.set({ [jobsKey(tabId)]: value });
  });
}

/** Terminal jobs are dropped so a long session cannot grow without bound. */
const KEEP_TERMINAL = 20;

export function pruneJobs(value: TabJobs): TabJobs {
  const terminal = (job: { state: string }) =>
    job.state === 'done' || job.state === 'failed' || job.state === 'canceled';
  const keep = <T extends { state: string }>(jobs: T[]): T[] => {
    const live = jobs.filter((job) => !terminal(job));
    const done = jobs.filter(terminal).slice(-KEEP_TERMINAL);
    return [...live, ...done];
  };
  return { direct: keep(value.direct), streams: keep(value.streams) };
}

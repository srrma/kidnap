/**
 * The service worker.
 *
 * It owns detection bookkeeping, the job queues and the routing between
 * contexts. It holds no state in memory beyond what is cheap to rebuild,
 * because MV3 terminates it whenever it feels like it and every decision here
 * has to survive that.
 */

import { BUILTIN_ADDONS } from '../addons/builtin';
import { AddonRegistry, validateAddon } from '../addons/engine';
import { on, post } from '../bus/protocol';
import type { MediaItem, Settings } from '../core/types';
import { api } from '../platform';
import { load as loadSettings, onChange, save as saveSettings } from '../store/settings';
import * as store from '../store/tab';
import { scheduleBadge } from './badge';
import { build, isMuted, type Report } from './ingest';
import { resumeDirectQueue, wireJobs } from './jobs';
import { registerMenu } from './menu';
import { inspect } from './sniff';
import { isNavigation } from './tabreset';

const PROTECTED_REASON = 'Protected by encryption on this page';

let settings: Settings = {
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

const addons = new AddonRegistry(BUILTIN_ADDONS);

void (async () => {
  settings = await loadSettings();
  applyUserAddons(settings);
})();

function applyUserAddons(next: Settings): void {
  for (const spec of addons.list()) addons.remove(spec.id);
  addons.addAll(BUILTIN_ADDONS);
  for (const spec of next.userAddons) {
    const result = validateAddon(spec);
    if (result.ok) addons.add(result.spec);
  }
}

onChange((next) => {
  settings = next;
  applyUserAddons(next);
});

/*
 * Counters for the end-to-end harness.
 *
 * The chain from the page hook to a stored item crosses three contexts. When
 * it broke, nothing was visible anywhere: the panel simply showed fewer rows.
 * These make the hop that dropped a message readable from the harness.
 */
const diag = {
  apiBody: 0,
  noTab: 0,
  notClaimed: 0,
  badJson: 0,
  items: 0,
  rejected: 0,
  stored: 0,
  domBatches: 0,
  domItems: 0,
  domFirst: '',
  domHover: 0,
  domHoverLog: [] as string[],
};
/*
 * Published on the worker so a real browser session can be inspected without
 * a rebuild. Counters only, no media and no URLs.
 */
(globalThis as unknown as { __kidnapDiag: typeof diag }).__kidnapDiag = diag;

/**
 * Files whatever a detector reported.
 *
 * Every automatic detector funnels through here, so this is the one place a
 * muted host has to be checked. The right-click entry deliberately does not
 * come through here: pointing at something is a request, not detection.
 */
async function record(tabId: number, report: Report): Promise<boolean> {
  if (drmTabs.has(tabId)) {
    report = { ...report, protected: true, protectedReason: PROTECTED_REASON };
  }

  if (isMuted(report.url, settings)) return false;

  let item: MediaItem | null;
  try {
    item = build(report, tabId, settings, Date.now(), (url) => addons.rewrite(url));
  } catch {
    /* A throw here loses the item with nothing to show for it, so it is
       counted rather than swallowed. */
    diag.rejected += 1;
    return false;
  }
  if (!item) {
    diag.rejected += 1;
    return false;
  }

  const added = await store.add(tabId, item);
  if (added) {
    diag.stored += 1;
    scheduleBadge(tabId);
  }
  return added;
}

api.webRequest?.onHeadersReceived.addListener(
  (details): undefined => {
    void (async () => {
      const report = inspect(details, settings);
      if (report) await record(details.tabId, report);
    })();
  },
  { urls: ['<all_urls>'] },
  ['responseHeaders', 'extraHeaders'],
);

on('dom:media', (payload, sender) => {
  const tabId = sender.tab?.id;
  if (tabId === undefined || tabId < 0) return;
  diag.domBatches += 1;
  diag.domItems += payload.items.length;
  diag.domFirst = payload.items.map((raw) => raw.url).join(' ');

  void (async () => {
    for (const raw of payload.items) {
      const report: Report = {
        url: raw.url,
        detector: 'dom',
        width: raw.width,
        height: raw.height,
        alt: raw.alt,
        name: raw.name,
        title: raw.title,
        section: raw.section,
        pageUrl: payload.page?.url,
        pageTitle: payload.page?.title,
      };
      await record(tabId, report);
    }
  })();
});

on('hook:media', (payload, sender) => {
  const tabId = sender.tab?.id;
  if (tabId === undefined || tabId < 0) return;
  void record(tabId, { url: payload.url, detector: 'network' });
});

function tabIdOf(sender: chrome.runtime.MessageSender): number | undefined {
  const tabId = sender.tab?.id;
  return tabId === undefined || tabId < 0 ? undefined : tabId;
}

/**
 * Files what an add-on found. The add-on has already resolved every field it
 * knows, so all of it is carried through to storage.
 */
function absorb(tabId: number, items: MediaItem[]): void {
  diag.items += items.length;
  for (const item of items) {
    void record(tabId, {
      url: item.url,
      detector: 'addon',
      mime: item.mime,
      bytes: item.bytes,
      width: item.width,
      height: item.height,
      name: item.name,
      alt: item.alt,
      author: item.author,
      caption: item.caption,
      published: item.published,
      postId: item.postId,
      pageUrl: item.pageUrl,
      label: item.label,
      duration: item.duration,
      bitrate: item.bitrate,
      codecs: item.codecs,
      thumbnail: item.thumbnail,
      groupId: item.groupId,
      album: item.album,
      track: item.track,
    });
  }
}

on('api:body', (payload, sender) => {
  diag.apiBody += 1;
  const tabId = tabIdOf(sender);
  if (tabId === undefined) {
    diag.noTab += 1;
    return;
  }
  if (!addons.handles(payload.url)) {
    diag.notClaimed += 1;
    return;
  }

  let body: unknown;
  try {
    body = JSON.parse(payload.body);
  } catch {
    diag.badJson += 1;
    return;
  }

  absorb(tabId, addons.extract(payload.url, body, tabId));
});

on('doc:html', (payload, sender) => {
  diag.apiBody += 1;
  const tabId = tabIdOf(sender);
  if (tabId === undefined) {
    diag.noTab += 1;
    return;
  }
  if (!addons.wantsDocument(payload.url)) {
    diag.notClaimed += 1;
    return;
  }
  absorb(tabId, addons.extractText(payload.url, payload.html, tabId));
});

on('addons:markers', () => ({ markers: addons.documentMarkers() }));
on('addons:watch', () => ({
  watch: addons.watchTable().map(([host, paths]) => ({ host, paths })),
}));

/*
 * Tabs whose page negotiated EME. Recorded because a protected tab keeps
 * producing media after the flag fires: a lightbox lazy-loading the full-size
 * image arrives later still, and without this it would land unmarked with a
 * download control that fails.
 */
const drmTabs = new Set<number>();

on('drm:seen', (_payload, sender) => {
  const tabId = sender.tab?.id;
  if (tabId === undefined || tabId < 0) return;
  drmTabs.add(tabId);
  void markProtected(tabId);
});

/**
 * Flags every item in the tab as protected. EME was negotiated by the page, so
 * the media it produced is encrypted and cannot be reconstructed, and offering
 * a download button that will fail with a 403 is worse than saying why.
 */
async function markProtected(tabId: number): Promise<void> {
  const items = await store.list(tabId);
  for (const item of items) {
    if (item.protected) continue;
    await store.patch(tabId, store.hashOf(item.url), {
      protected: true,
      protectedReason: PROTECTED_REASON,
    });
  }
}

/*
 * The pointer position is never written to storage. A hover is transient and
 * high frequency, and routing it through the session store would mean a write
 * per element the cursor crossed for a value that is stale a moment later.
 */
on('dom:hover', async (payload, sender) => {
  const tabId = sender.tab?.id;
  if (tabId === undefined) return;
  diag.domHover += 1;
  diag.domHoverLog.push(payload.urls.join(' '));
  if (diag.domHoverLog.length > 6) diag.domHoverLog.shift();
  /*
   * On the runtime channel rather than the tab one. A panel is an extension
   * page, not the tab's content script, so a message addressed to the tab never
   * reaches it. Every open panel hears this, so the tab is named in the
   * payload and a panel showing a different tab drops it.
   */
  post('panel:hover', { urls: payload.urls, tabId });
});

on('picker:set', async ({ tabId, on: wanted }) => {
  await api.tabs
    .sendMessage(tabId, { to: 'picker', payload: { on: wanted } })
    .catch(() => undefined);
});

on('media:list', async ({ tabId }) => ({ items: await store.list(tabId) }));
on('media:clear', async ({ tabId }) => {
  await store.clear(tabId);
  scheduleBadge(tabId);
});
on('settings:get', () => settings);
on('settings:set', async (changes) => {
  settings = await saveSettings(changes);
  /* The add-ons are registered again here rather than waiting for the
     storage event, because a setting that has just been saved is expected to
     have taken effect at once. */
  applyUserAddons(settings);
  return settings;
});
on('addons:list', () => ({
  builtin: [...BUILTIN_ADDONS],
  user: settings.userAddons.flatMap((spec) => {
    const checked = validateAddon(spec);
    return checked.ok ? [checked.spec] : [];
  }),
}));
on('jobs:get', async ({ tabId }) => store.jobs(tabId));

api.tabs.onRemoved.addListener((tabId) => {
  drmTabs.delete(tabId);
  void store.clear(tabId);
});

api.tabs.onUpdated.addListener((tabId, change) => {
  if (!isNavigation(change)) return;
  /* A navigation makes every previously captured URL a different page. */
  drmTabs.delete(tabId);
  void store.clear(tabId);
  scheduleBadge(tabId);
});

api.tabs.onActivated.addListener(({ tabId }) => scheduleBadge(tabId));

api.runtime.onInstalled.addListener(() => {
  registerMenu();
});

/*
 * Clicking the toolbar icon opens the panel rather than a popup, because the
 * popup only ever restated a count and pointed here.
 *
 * Set on every worker start rather than only on install: the worker is torn
 * down constantly, and re-asserting the behavior is cheap and idempotent.
 * Firefox has no sidePanel API at all, so the check is a capability test
 * rather than a browser test.
 */
if (api.sidePanel?.setPanelBehavior) {
  void api.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
}

wireJobs();
void resumeDirectQueue();

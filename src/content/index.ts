/**
 * The content script orchestrator.
 *
 * It injects the page hook, runs the DOM sweep, and stays out of the way
 * afterwards. Everything it learns is forwarded to the background, which owns
 * all state, so this file holds no more than the diff set needed to avoid
 * resending URLs the background already has.
 */

import { BUILTIN_ADDONS } from '../addons/builtin';
import { post, request, type WatchEntry } from '../bus/protocol';
import { guessMime } from '../core/kind';
import type { Settings } from '../core/types';
import { api } from '../platform';
import { SETTINGS_KEY } from '../store/settings';
import { firstSweep, readPage, scrape } from './dom';
import { startPicker, stopPicker } from './picker';

const RESCAN_MS = 600;

/**
 * The longest the sweep may be put off.
 *
 * The sweep is debounced, because a page that rewrites itself constantly
 * would otherwise cost a sweep per mutation. A debounce alone starves on a
 * live feed, where the mutations never stop and the list goes stale while the
 * page carries on. The cap keeps the list fresh without giving up the
 * debounce.
 */
const RESCAN_MAX_MS = 2000;

const seen = new Set<string>();
let sweepTimer: ReturnType<typeof setTimeout> | null = null;
let firstSweepAt = 0;
let observer: MutationObserver | null = null;

/*
 * The script-tag injection below runs on Firefox only. On Chromium the
 * manifest delivers the hook itself, so there is nothing to inject.
 *
 * Injected into the page's own context at document_start, where there is no
 * <head> yet and the site is still rewriting the document. Three constraints
 * shape the injection:
 *
 * - Removing the script element right after appending it races the load. The
 *   element can go before the browser fetches it, so the hook silently never
 *   runs. It is removed on load instead, and only then.
 * - A single-frame page can replace its head after we inject, taking the hook
 *   with it. The hook guards against running twice, so injecting again is safe.
 * - document_start means documentElement but not head, so that is what we
 *   attach to.
 */
api.runtime.onMessage.addListener(
  (
    message: { to?: string; payload?: { on?: boolean } },
    _sender: unknown,
    sendResponse: (r: unknown) => void,
  ) => {
    if (message?.to !== 'picker') return false;
    if (message.payload?.on) startPicker();
    else stopPicker();
    sendResponse({ heard: true, on: message.payload?.on });
    return true;
  },
);

function injectHook(): void {
  try {
    const script = document.createElement('script');
    script.src = api.runtime.getURL('page-hook.js');
    script.async = false;
    script.dataset.kidnap = 'hook';
    script.addEventListener('load', () => script.remove(), { once: true });
    (document.head ?? document.documentElement).appendChild(script);
  } catch {
    /* a page with a strict policy may refuse the injection entirely */
  }
}

let hookReady = false;
let attempts = 0;

/**
 * Whether the manifest delivers the hook itself, in the page's own world.
 *
 * Chromium declares page-hook.js as a MAIN-world content script, so the
 * browser puts it in the page at document_start with no resource to load and
 * no injection to race. Firefox does not implement the manifest field
 * reliably, so there the hook still arrives as a script tag, which is what
 * the retry loop below is for.
 */
const nativeHook = (api.runtime.getManifest().content_scripts ?? []).some(
  (entry) =>
    (entry as { world?: string }).world === 'MAIN' && (entry.js ?? []).includes('page-hook.js'),
);

/** Keeps trying until the hook answers, then stops for good. */
function ensureHook(): void {
  if (hookReady || attempts >= 6) return;
  attempts += 1;
  injectHook();
  setTimeout(ensureHook, 250 * attempts);
}

/** The endpoints the built-in add-ons want to see a body from. */
function builtInTable(): WatchEntry[] {
  return BUILTIN_ADDONS.filter((spec) => spec.apiPaths?.length).flatMap((spec) =>
    spec.hosts.map((host) => ({ host, paths: spec.apiPaths ?? [] })),
  );
}

/**
 * Hands the table of endpoints to watch over to the page hook.
 *
 * The built-in table is held here as well as in the background, because the
 * hook needs it before the page's first request and a round trip is long
 * enough to miss one. The background is asked as well, because it is where
 * the user's own add-ons live: a table built only from the built-ins would
 * leave every add-on the user pasted in unwatched, and its rules would never
 * see a body.
 *
 * The hook takes the latest table it is given, so the user's add-ons start
 * being watched as soon as the answer arrives.
 */
async function handOverConfig(): Promise<void> {
  window.postMessage({ source: 'kidnap', type: 'config', watch: builtInTable() }, '*');
  try {
    const answer = await request('addons:watch', undefined);
    window.postMessage({ source: 'kidnap', type: 'config', watch: answer.watch }, '*');
  } catch {
    /* the background is not listening; the hook watches the built-ins */
  }
}

/*
 * The page hook announces itself when it loads, because on Firefox it is
 * injected at document_start and therefore usually loads after this script
 * has already run. Answering the announcement is what makes the watch table
 * arrive at all.
 *
 * Any page can post the same message, and one that arrives before the hook has
 * finished loading must not be allowed to consume the one handover, or the real
 * hook is ignored once it arrives and the add-on chain is dead on that page
 * with nothing to show for it. The handover is therefore not a one-shot: it is
 * idempotent, so answering again costs one message and cannot be lost.
 *
 * The announcement cannot be authenticated. The hook runs in the page's own
 * world and this script runs in an isolated one, so they share the DOM but not
 * the window: anything the hook can be asked about, the page can read too. A
 * site that forges a handover can only make the panel list media the page
 * already has, which it could do by rendering it.
 */
function awaitHook(): void {
  window.addEventListener('message', (event: MessageEvent) => {
    if (event.source !== window) return;
    const data = event.data as { source?: string; type?: string } | null;
    if (data?.source !== 'kidnap' || data.type !== 'ready') return;
    hookReady = true;
    handOverConfig();
  });

  /*
   * When the manifest delivers the hook, it can have run before this listener
   * existed, so the announcement was missed and would never come again: the
   * hook announces itself once. The table is handed over unconditionally as
   * well, which covers both orders. The hook takes the latest table it is
   * given, so a duplicate costs one message and cannot be lost.
   */
  if (nativeHook) {
    void handOverConfig();
    return;
  }

  ensureHook();
}

let documentOffered = false;

/**
 * Hands the page over as text, for the sites that render their data into the
 * HTML instead of fetching it.
 *
 * The check is done here rather than in the background because the markers are
 * cheap to test against a string the page already holds in memory, while
 * sending the document is not cheap at all: a font catalog page is around
 * 400 KB of markup. Asking first and testing locally means a normal page costs
 * one small message and nothing more.
 */
async function offerDocument(): Promise<void> {
  if (documentOffered) return;
  try {
    const { markers } = await request('addons:markers', undefined);
    if (markers.length === 0) return;
    const html = document.documentElement?.outerHTML ?? '';
    if (!markers.some((marker) => html.includes(marker))) return;
    post('doc:html', { url: location.href, html });
    documentOffered = true;
  } catch {
    /* the background is not listening, or the page went away */
  }
}

function sweep(): void {
  /*
   * A tab nobody is looking at is not changing in any way a user would notice,
   * and the page is very likely not either. Sweeping it anyway is what costs a
   * background tab a core and a flat battery for as long as it stays open, and
   * the sweep on becoming visible catches up whatever was missed.
   */
  if (document.hidden) return;
  const { items } = scrape(document, seen);
  if (items.length === 0) return;
  post('dom:media', { items, page: readPage(document) });
}

function scheduleSweep(): void {
  if (sweepTimer !== null) clearTimeout(sweepTimer);
  const waited = Date.now() - firstSweepAt;
  const delay = waited >= RESCAN_MAX_MS ? 0 : Math.max(RESCAN_MS - waited, 0);
  sweepTimer = setTimeout(() => {
    sweepTimer = null;
    firstSweepAt = Date.now();
    sweep();
  }, delay);
}

function startObserver(): void {
  if (observer || !document.body) return;
  observer = new MutationObserver(scheduleSweep);
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: [
      'src',
      'srcset',
      'href',
      'poster',
      'data-src',
      'data-original',
      'style',
      'content',
    ],
  });

  /* A hidden tab skips its sweeps, so this is what brings it back up to date. */
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) sweep();
  });
}

/* The page hook runs in the page's own context and can only talk over
   postMessage. Incoming messages are validated rather than trusted, because
   the page can post anything it likes. */
window.addEventListener('message', (event) => {
  if (event.source !== window) return;
  const data = event.data as {
    source?: string;
    type?: string;
    url?: string;
    body?: string;
  } | null;
  if (data?.source !== 'kidnap') return;

  if (data.type === 'media' && typeof data.url === 'string' && guessMime(data.url)) {
    post('hook:media', { url: data.url, source: 'hook' });
    return;
  }

  if (data.type === 'api' && typeof data.url === 'string' && typeof data.body === 'string') {
    post('api:body', { url: data.url, body: data.body });
    return;
  }

  /* A blob is a signal that the player assembled something. The real URL was
     already seen by the network sniffer, so the useful response is to rescan
     rather than to list something that cannot be downloaded. */
  if (data.type === 'blob') scheduleSweep();
});

/* EME: the page negotiated encryption, so anything it plays is protected. */
function watchEncryption(): void {
  for (const media of document.querySelectorAll('video,audio')) {
    const element = media as HTMLMediaElement & { mediaKeys?: unknown };
    element.addEventListener('encrypted', () => post('drm:seen', {}));
    if (element.mediaKeys) post('drm:seen', {});
  }
}

async function loadSettings(): Promise<void> {
  const stored = await api.storage.sync.get(SETTINGS_KEY);
  const settings = (stored[SETTINGS_KEY] as Settings | undefined) ?? null;
  if (!settings?.autoScroll) return;
  await autoScroll();
}

/**
 * Nudges a lazy-loading page into revealing more of itself. Off by default,
 * because scrolling a page the user is reading is rude.
 */
async function autoScroll(): Promise<void> {
  const step = Math.round(window.innerHeight * 0.9);
  let previous = -1;
  for (let i = 0; i < 40; i += 1) {
    const next = Math.min(window.scrollY + step, document.body.scrollHeight);
    if (next === previous) break;
    previous = next;
    window.scrollTo({ top: next, behavior: 'instant' });
    sweep();
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function followNavigation(): void {
  let current = location.href;
  const check = (): void => {
    if (location.href === current) return;
    current = location.href;
    seen.clear();
    documentOffered = false;
    sweep();
    void offerDocument();
  };
  addEventListener('popstate', check);
  for (const method of ['pushState', 'replaceState'] as const) {
    const original = history[method];
    history[method] = function patched(this: History, ...args: unknown[]) {
      const result = original.apply(this, args as never);
      check();
      return result;
    };
  }
}

/*
 * awaitHook attaches its listener and then injects, in that order. Injecting
 * first left a window where a cached page-hook.js could execute and announce
 * before anything was listening, and the retry could not recover it: the hook
 * returns early when it has already installed itself, so it never announces
 * twice. On a warm cache the watch table silently never arrived.
 */
awaitHook();

function begin(): void {
  firstSweepAt = Date.now();
  const first = firstSweep(document);
  for (const item of first.items) seen.add(item.url);
  if (first.items.length > 0) post('dom:media', { items: first.items, page: first.page });
  startObserver();
  watchEncryption();
  void loadSettings();
  void offerDocument();
  followNavigation();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', begin, { once: true });
} else {
  begin();
}

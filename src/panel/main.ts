/**
 * The panel.
 *
 * Rendering is keyed by item id. A row is reused but re-updated in place
 * whenever its item changes, so a size that arrives late, or a DRM flag set
 * after the row is on screen, is shown rather than waiting for a full rebuild.
 */

import { request } from '../bus/protocol';
import { buildFilename, DEFAULT_TEMPLATE } from '../core/filename';
import { consolidate, sortItems, totalBytes } from '../core/rows';
import type {
  DirectJob,
  MediaItem,
  MediaKind,
  Settings,
  StreamJob,
  TabJobs,
} from '../core/types';
import { canonical, displayHost, fileNameOf } from '../core/url';
import { activeTabId, api, supportsSidePanel } from '../platform';
import { bytes, clear, duration, el, toast } from './dom';
import { toJson } from './export';
import { saveFontAsTtf } from './font';
import { cached, posterSource, releaseAll, request as requestPoster } from './poster';
import { openPreview } from './preview';
import { openSettings } from './settings';

type Filter = MediaKind | 'all';

/* Short enough that a single detection still feels immediate, long enough that
   a burst of them costs one render rather than one each. */
const REFRESH_SETTLE_MS = 60;

const FILTERS: Array<{ id: Filter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'image', label: 'Images' },
  { id: 'video', label: 'Videos' },
  { id: 'audio', label: 'Audio' },
  { id: 'stream', label: 'Streams' },
  { id: 'document', label: 'Files' },
  { id: 'font', label: 'Fonts' },
  { id: 'torrent', label: 'Torrents' },
];

interface State {
  tabId: number | null;
  raw: MediaItem[];
  rows: MediaItem[];
  filter: Filter;
  settings: Settings | null;
  jobs: TabJobs;
  selected: Set<string>;
  selecting: boolean;
  error: string | null;
  loading: boolean;
  picking: boolean;
  /** The URLs the pointer was last over, so the row stays lit across a redraw. */
  hovered: string[];
}

const state: State = {
  tabId: null,
  raw: [],
  rows: [],
  filter: 'all',
  settings: null,
  jobs: { direct: [], streams: [] },
  selected: new Set(),
  selecting: false,
  error: null,
  loading: true,
  picking: false,
  hovered: [],
};

const root = document.getElementById('app') as HTMLElement;

/*
 * The list is one element for the life of the page because the poster
 * IntersectionObserver uses it as a root. That makes emptying it this render's
 * job: reusing the node without clearing it left the previous render's loading
 * or empty state sitting on top of live rows.
 */
const listElement = el('div', { class: 'list', role: 'list' });
const renderedRows = new Map<string, HTMLElement>();

/*
 * The panel can be pointed at a specific tab with ?tabId=. That is how it is
 * deep-linked, and how it is reached on Firefox, which has no side panel and
 * opens this page as an ordinary tab instead.
 */

/* Firefox has no offscreen document, so assembly runs here. */
if (!supportsSidePanel() || !api.offscreen) {
  void import('../offscreen/assemble').then((module) => module.startAssembling());
}

async function boot(): Promise<void> {
  state.tabId = await activeTabId();
  try {
    state.settings = await request('settings:get', undefined);
    await refresh();
  } catch (error) {
    state.error = String(error);
    state.loading = false;
    render();
  }
  if (refreshPending) {
    refreshPending = false;
    scheduleRefresh();
  }
}

async function read(): Promise<void> {
  if (state.tabId === null) return;
  try {
    const { items } = await request('media:list', { tabId: state.tabId });
    state.raw = items;
    state.jobs = await request('jobs:get', { tabId: state.tabId });
    state.error = null;
  } catch (error) {
    state.error = String(error);
  }
  state.loading = false;
  try {
    render();
  } catch (error) {
    /*
     * A row that cannot be drawn must not take the whole list with it. The
     * rows that were drawn stay, and the failure is reported instead of
     * leaving an empty list with nothing to explain it.
     */
    console.error('[kidnap] the list could not be drawn', error);
    state.error = state.error ?? 'The list could not be drawn.';
    const holder = el('div', { class: 'state' }, [
      el('div', { class: 'state-title' }, ['The list could not be drawn']),
      el('div', { class: 'state-detail' }, [String(error)]),
    ]);
    clear(listElement);
    /* The row map must forget the nodes this list just dropped, or the next
       render would re-adopt detached elements. */
    renderedRows.clear();
    listElement.append(holder);
  }
}

/**
 * One read at a time.
 *
 * Storage changes arrive faster than the background can answer while a page is
 * loading media, and letting reads overlap meant two things went wrong at once:
 * the background was asked the same question repeatedly, and a read that had
 * already been superseded could fail last and leave an error over rows that
 * were on screen and correct. A change that lands mid-read is honoured by
 * reading again once.
 */
let reading: Promise<void> | null = null;
let again = false;

function refresh(): Promise<void> {
  if (reading) {
    again = true;
    return reading;
  }
  reading = (async () => {
    do {
      again = false;
      await read();
    } while (again);
  })().finally(() => {
    reading = null;
  });
  return reading;
}

/**
 * A slow poll, on top of the storage events.
 *
 * The events are what makes the list feel live, and they arrive for every
 * change. A poll is the backstop for the case where one does not: the panel
 * opens while a page is still loading its media, and the change that filled
 * the list arrived before the panel was listening. Two seconds is slow enough
 * to cost nothing and quick enough that nobody sees the gap.
 */
setInterval(() => {
  if (document.hidden) return;
  if (state.tabId === null) return;
  void refresh();
}, 2000);

/** The background owns the store, so storage changes drive the refresh. */
api.runtime.onMessage.addListener(
  (message: { to?: string; payload?: { urls?: string[]; tabId?: number } }) => {
    if (message?.to !== 'panel:hover') return;
    if (message.payload?.tabId !== state.tabId) return;
    if (!state.picking) return;
    highlight(message.payload?.urls ?? []);
  },
);

/*
 * Detection writes items in batches, and each batch is a burst of storage
 * events. Re-rendering on every one of them rebuilt the whole list dozens of
 * times for a single scroll, so a quiet frame of settling is collapsed into
 * one render instead.
 */
let refreshTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleRefresh(): void {
  if (refreshTimer !== null) return;
  refreshTimer = setTimeout(() => {
    refreshTimer = null;
    void refresh();
  }, REFRESH_SETTLE_MS);
}

/**
 * The background owns the store, so storage changes drive the refresh.
 *
 * A change can arrive before the panel knows which tab it is looking at,
 * which is the moment a page is still loading its media. The change is
 * remembered and the refresh happens once the tab is known, so the list is
 * not left showing nothing.
 */
let refreshPending = false;

api.storage.onChanged.addListener((changes, area) => {
  if (area !== 'session') return;
  if (state.tabId === null) {
    refreshPending = true;
    return;
  }
  const prefix = `:${state.tabId}:`;
  const index = `x:${state.tabId}`;
  if (Object.keys(changes).some((key) => key.includes(prefix) || key === index)) {
    scheduleRefresh();
  }
});

api.tabs.onActivated.addListener(() => {
  state.selected.clear();
  state.selecting = false;
  void boot();
});

function visible(): MediaItem[] {
  const rows = consolidate(state.raw);
  state.rows = rows;
  const mode = state.settings?.sort ?? 'recent';
  if (state.filter === 'all') return sortItems(rows, mode);
  return sortItems(
    rows.filter((item) => item.kind === state.filter),
    mode,
  );
}

function counts(rows: MediaItem[]): Record<Filter, number> {
  const base: Record<Filter, number> = {
    all: 0,
    image: 0,
    video: 0,
    audio: 0,
    stream: 0,
    document: 0,
    font: 0,
    torrent: 0,
  };
  for (const item of rows) {
    base.all += 1;
    base[item.kind] += 1;
  }
  return base;
}

/*
 * The chrome above and below the list is swapped on every render, but the
 * list itself is never detached and never emptied: the rows are reconciled in
 * place against the nodes already there. Detaching the list was what lost the
 * scroll position -- a panel that snapped back to the top within two seconds
 * of any scroll, on the poll alone, however carefully the rows were rebuilt
 * afterwards. Swapping only the placeholder lets a render move the list
 * between its empty state and its rows without a rebuild.
 */
let headerElement: HTMLElement | null = null;
let filtersElement: HTMLElement | null = null;
let selectionElement: HTMLElement | null = null;
let queueElement: HTMLElement | null = null;

function render(): void {
  const items = visible();
  /*
   * visible() has already consolidated the whole list into state.rows, so the
   * tab counts are counted from there. Doing it again built the same two maps
   * over every item and spread every one of them a second time, on every
   * storage change, which on a busy page is many times a second.
   */
  const tabCounts = counts(state.rows);

  const nextHeader = header(items);
  if (headerElement) headerElement.replaceWith(nextHeader);
  else root.append(nextHeader);
  headerElement = nextHeader;

  const nextFilters = filters(tabCounts);
  if (filtersElement) filtersElement.replaceWith(nextFilters);
  else root.append(nextFilters);
  filtersElement = nextFilters;

  if (selectionElement) {
    selectionElement.remove();
    selectionElement = null;
  }
  if (state.selecting) {
    selectionElement = selectionBar(items);
    listElement.before(selectionElement);
  }

  const placeholder = stateView(items);
  const existingState = listElement.querySelector('.state');
  if (placeholder) {
    if (existingState) existingState.replaceWith(placeholder);
    else listElement.prepend(placeholder);
  } else {
    existingState?.remove();
  }

  reconcile(listElement, items);

  if (!listElement.isConnected) root.append(listElement);

  const nextQueue = renderQueue();
  if (queueElement) {
    queueElement.remove();
    queueElement = null;
  }
  if (nextQueue) {
    root.append(nextQueue);
    queueElement = nextQueue;
  }

  /* The row the pointer is over may have arrived since the last message. */
  markHovered(false);
}

function stateView(items: MediaItem[]): HTMLElement | null {
  if (state.loading) {
    return el('div', { class: 'state' }, [
      el('div', { class: 'state-title' }, ['Looking at this tab']),
      el('div', { class: 'state-detail' }, ['Waiting for the first response to arrive.']),
    ]);
  }

  if (state.error) {
    return el('div', { class: 'state' }, [
      el('div', { class: 'state-title' }, ['Could not read this tab']),
      el('div', { class: 'state-detail' }, [state.error]),
      el('button', { class: 'act-primary', type: 'button', onClick: () => void refresh() }, [
        'Try again',
      ]),
    ]);
  }

  if (state.raw.length === 0) {
    return el('div', { class: 'state' }, [
      el('div', { class: 'state-title' }, ['Nothing found yet']),
      el('div', { class: 'state-detail' }, [
        'Media shows up here as the page loads it. If the tab is already open, reload it and come back.',
      ]),
    ]);
  }

  if (items.length === 0) {
    return el('div', { class: 'state' }, [
      el('div', { class: 'state-title' }, [`No ${labelFor(state.filter).toLowerCase()} here`]),
      el('div', { class: 'state-detail' }, [
        `${state.raw.length} item${state.raw.length === 1 ? '' : 's'} found in this tab. Pick another filter to see them.`,
      ]),
    ]);
  }

  return null;
}

function labelFor(filter: Filter): string {
  return FILTERS.find((entry) => entry.id === filter)?.label ?? 'All';
}

function header(items: MediaItem[]): HTMLElement {
  /*
   * The bulk actions take what is on screen, not everything in the tab, because
   * the count beside the title counts the filtered rows. Acting on a different
   * set than the one the number describes would download files the user cannot
   * see and cannot account for.
   */
  const count = items.length;
  const theme = state.settings?.theme ?? 'system';
  const themeButton = el(
    'button',
    {
      class: 'icon-button',
      type: 'button',
      title: `Theme: ${theme}`,
      'aria-label': `Theme: ${theme}. Activate to change.`,
      onClick: () => void cycleTheme(theme),
    },
    [theme === 'light' ? '☀' : theme === 'dark' ? '☾' : '◐'],
  );

  /*
   * The way out of selection mode is a control in the same place as the way
   * in. Swapping it for the bulk actions would leave anyone who entered it with
   * no way back except reloading the page.
   */
  const bulk: Node[] = state.selecting
    ? [
        el(
          'button',
          { class: 'act-quiet', type: 'button', onClick: () => void copyAll(items) },
          ['Copy all URLs'],
        ),
        el(
          'button',
          {
            class: 'act-primary',
            type: 'button',
            disabled: count === 0,
            onClick: () => void downloadAll(items),
          },
          [`Download all ${count}`],
        ),
      ]
    : [];

  const toggle = state.selecting
    ? el(
        'button',
        {
          class: 'act-quiet',
          type: 'button',
          'aria-label': 'Finish selecting',
          title: 'Finish selecting',
          onClick: () => exitSelection(),
        },
        ['Done'],
      )
    : el(
        'button',
        {
          class: 'icon-button',
          type: 'button',
          'aria-label': 'Select items',
          'aria-pressed': 'false',
          title: 'Select items',
          onClick: () => {
            state.selecting = true;
            render();
          },
        },
        ['☑'],
      );

  return el('header', { class: 'bar' }, [
    el('h1', { class: 'bar-title' }, ['Kidnap']),
    el('span', { class: 'count' }, [count === 1 ? '1 item' : `${count} items`]),
    el('div', { class: 'spacer' }),
    ...bulk,
    el(
      'button',
      {
        class: state.picking ? 'icon-button icon-button-on' : 'icon-button',
        type: 'button',
        'aria-pressed': String(state.picking),
        'aria-label': 'Point at a picture on the page to find its row',
        title: 'Point at a picture on the page to find its row',
        onClick: () => {
          state.picking = !state.picking;
          if (state.tabId !== null)
            void request('picker:set', { tabId: state.tabId, on: state.picking });
          render();
        },
      },
      [state.picking ? '◎' : '○'],
    ),
    el(
      'button',
      {
        class: 'icon-button',
        type: 'button',
        'aria-label': 'Export the list as JSON',
        title: 'Export the list as JSON',
        onClick: () => exportList(),
      },
      ['{}'],
    ),
    toggle,
    themeButton,
    el(
      'button',
      {
        class: 'icon-button',
        type: 'button',
        'aria-label': 'Settings',
        title: 'Settings',
        onClick: () => openSettings(state.settings, onSaved),
      },
      ['⚙'],
    ),
  ]);
}

function exitSelection(): void {
  state.selecting = false;
  state.selected.clear();
  render();
}

async function cycleTheme(current: Settings['theme']): Promise<void> {
  const order: Settings['theme'][] = ['system', 'light', 'dark'];
  const next = order[(order.indexOf(current) + 1) % order.length] ?? 'system';
  state.settings = await request('settings:set', { theme: next });
  applyTheme(next);
  render();
}

function applyTheme(theme: Settings['theme']): void {
  if (theme === 'system') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', theme);
}

function filters(tabCounts: Record<Filter, number>): HTMLElement {
  const strip = el('div', {
    class: 'filters',
    role: 'group',
    'aria-label': 'Filter by type',
  });
  for (const filter of FILTERS) {
    /*
     * Pressed, not a tab. These filter one list rather than switching between
     * panels, so the tab role promised a tabpanel that never existed, arrow
     * key navigation that was never wired up, and a roving tab order that
     * never happened. A screen reader was told all three and got none.
     */
    strip.append(
      el(
        'button',
        {
          class: 'tab',
          type: 'button',
          'aria-pressed': String(state.filter === filter.id),
          onClick: () => {
            state.filter = filter.id;
            render();
          },
        },
        [filter.label, el('span', { class: 'tab-count' }, [String(tabCounts[filter.id] ?? 0)])],
      ),
    );
  }
  return strip;
}

function selectionBar(items: MediaItem[]): HTMLElement {
  const chosen = state.rows.filter((item) => state.selected.has(item.id));
  const total = totalBytes(chosen);

  return el('div', { class: 'selection' }, [
    el('span', { class: 'count' }, [
      `${chosen.length} selected${total > 0 ? `, ${bytes(total)}` : ''}`,
    ]),
    el('div', { class: 'spacer' }),
    el(
      'button',
      {
        class: 'act-quiet',
        type: 'button',
        onClick: () => {
          for (const item of items) state.selected.add(item.id);
          render();
        },
      },
      ['Select all'],
    ),
    el(
      'button',
      {
        class: 'act-quiet',
        type: 'button',
        disabled: chosen.length === 0,
        onClick: () => void download(chosen),
      },
      ['Download'],
    ),
    el(
      'button',
      {
        class: 'act-quiet',
        type: 'button',
        disabled: chosen.length === 0,
        onClick: () => void copyUrls(chosen),
      },
      ['Copy URLs'],
    ),
  ]);
}

/**
 * Puts the rows into the list in order, reusing the nodes that are still
 * wanted and dropping the ones that are not.
 */
function reconcile(list: HTMLElement, items: MediaItem[]): void {
  const wanted = new Set(items.map((item) => item.id));

  for (const [id, node] of renderedRows) {
    if (!wanted.has(id)) {
      releaseRow(node);
      node.remove();
      renderedRows.delete(id);
    }
  }

  let previous: Element | null = null;
  const stateNode = list.querySelector('.state');

  for (const item of items) {
    let node = renderedRows.get(item.id);
    if (!node) {
      node = row(item);
      renderedRows.set(item.id, node);
    } else {
      update(node, item);
    }

    const shouldFollow =
      previous === null
        ? node.previousElementSibling === null
        : node.previousElementSibling !== previous;
    if (shouldFollow) {
      list.insertBefore(node, stateNode ? stateNode.nextSibling : null);
    }
    previous = node;
  }
}

/**
 * Lights the row the pointer is over on the page.
 *
 * `currentSrc` is included by the content script precisely so that a hovered
 * element and a scraped one produce the same string, so this is a comparison
 * rather than a heuristic. Canonicalising both sides covers the fragment and
 * the relative-path cases the two could still disagree on.
 */
function highlight(urls: string[]): void {
  state.hovered = urls;
  markHovered(true);
}

/**
 * Applies the hover to the list as it stands.
 *
 * The row can arrive after the pointer has already been over it, because the
 * media is reported from the page. The list is redrawn when that happens, so
 * the mark is applied again after every redraw.
 */
function markHovered(scroll: boolean): void {
  const previous = listElement.querySelector('.row-pick');
  if (previous) previous.classList.remove('row-pick');
  if (state.hovered.length === 0) return;

  const wanted = new Set(state.hovered.map(canonical));

  /*
   * A rendition counts. On a page that serves one picture at six sizes, what
   * the pointer is over is whichever size the browser chose, and the row is
   * whichever size was detected first. They are the same picture, and the
   * whole reason the row carries a quality picker is that it knows so.
   */
  const row = state.rows.find(
    (item) =>
      wanted.has(canonical(item.url)) ||
      item.variants?.some((variant) => wanted.has(canonical(variant.url))),
  );
  if (!row) return;

  const node = listElement.querySelector<HTMLElement>(`[data-id="${CSS.escape(row.id)}"]`);
  if (!node) return;
  node.classList.add('row-pick');

  if (!scroll) return;
  /*
   * Only when the row is actually off screen. Scrolling on every hover would
   * fight the person's own scrolling, and on a long list the row is usually
   * nowhere near where they were last looking.
   */
  const box = node.getBoundingClientRect();
  const view = listElement.getBoundingClientRect();
  if (box.top < view.top || box.bottom > view.bottom) {
    node.scrollIntoView({ block: 'nearest' });
  }
}

/**
 * Hands the whole list over as JSON, for an add-on author or a bug report.
 */
function exportList(): void {
  const rows = visible();
  if (rows.length === 0) {
    toast('Nothing to export');
    return;
  }
  const body = toJson(rows, {
    extension: 'kidnap',
    page: rows.find((item) => item.pageUrl)?.pageUrl,
    exportedAt: new Date().toISOString(),
  });
  const blob = new Blob([body], { type: 'application/json' });
  const href = URL.createObjectURL(blob);
  const link = el('a', { href, download: 'kidnap-export.json' });
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(href);
  toast(`Exported ${rows.length} ${rows.length === 1 ? 'item' : 'items'}`);
}

function row(item: MediaItem): HTMLElement {
  const node = el('div', { class: 'row', role: 'listitem', 'data-id': item.id });
  update(node, item);
  return node;
}

/**
 * What a row shows, in one string.
 *
 * The list is redrawn whenever the store changes, and a page that is loading
 * media changes it many times a second. Rebuilding every row each time threw
 * away the decoded poster and re-queued it. Comparing this signature means a
 * row is only rebuilt when something it actually shows has changed.
 */
function rowSignature(item: MediaItem): string {
  return [
    item.kind,
    item.name ?? '',
    item.url,
    item.bytes ?? '',
    item.width ?? '',
    item.height ?? '',
    item.label ?? '',
    item.duration ?? '',
    item.protected ? '1' : '0',
    item.thumbnail ?? '',
    item.author ?? '',
    item.pageUrl ?? '',
    item.variants?.length ?? 0,
    state.selecting ? '1' : '0',
    state.selected.has(item.id) ? '1' : '0',
  ].join('|');
}

function update(node: HTMLElement, item: MediaItem): void {
  const signature = rowSignature(item);
  if (node.dataset.signature === signature) return;
  node.dataset.signature = signature;

  const selected = state.selected.has(item.id);
  node.dataset.selected = String(selected);
  node.dataset.protected = String(item.protected === true);
  node.setAttribute('aria-label', describeItem(item));
  clear(node);

  if (state.selecting) {
    const box = el('input', {
      class: 'check',
      type: 'checkbox',
      'aria-label': `Select ${item.name ?? item.url}`,
    });
    box.checked = selected;
    box.addEventListener('change', () => {
      if (box.checked) state.selected.add(item.id);
      else state.selected.delete(item.id);
      render();
    });
    /* Wrapped so the target is a fingertip wide. The box itself stays 18px,
       which is what a checkbox should look like. */
    node.append(el('label', { class: 'check-wrap' }, [box]));
  }

  /*
   * The row is the preview trigger rather than a separate Open control. A
   * button that duplicates "click the thing next to it" trains people to hunt
   * for the control instead of clicking what they meant, and it costs a column
   * in a panel this narrow.
   *
   * It is a real button, not a div with a click handler, so Tab reaches it,
   * Enter and Space activate it, and the focus ring comes for free.
   */
  const opener = el(
    'button',
    {
      class: 'row-open',
      type: 'button',
      'aria-label': `Preview ${item.name ?? item.url}`,
    },
    [thumb(node, item), meta(item)],
  );
  opener.addEventListener('click', () => openPreview(item, download));

  node.append(opener, actions(item));
}

const KIND_LABELS: Record<string, string> = {
  video: 'VIDEO',
  audio: 'AUDIO',
  stream: 'STREAM',
  document: 'FILE',
  image: 'IMAGE',
  font: 'FONT',
  torrent: 'TORRENT',
};

function thumb(rowNode: HTMLElement, item: MediaItem): HTMLElement {
  const frame = el('div', { class: 'thumb', 'data-kind': item.kind, 'aria-hidden': 'true' });
  const source = posterSource(item);

  if (source === 'addon') {
    const ready = cached(item.thumbnail ?? '') ?? item.thumbnail;
    frame.append(el('img', { src: ready, alt: '', loading: 'lazy', class: 'thumb-img' }));
    watchImage(frame, item);
    return frame;
  }

  if (source === 'frame') {
    const already = cached(item.url);
    if (already) {
      frame.append(el('img', { src: already, alt: '', class: 'thumb-img' }));
      markPlay(frame);
      return frame;
    }
    /* Painted empty until the observer says the row is on screen. */
    frame.dataset.pending = 'true';
    markPlay(frame);
    queuePoster(rowNode, frame, item);
    return frame;
  }

  if (item.kind === 'image' && !item.protected) {
    frame.append(el('img', { src: item.url, alt: '', loading: 'lazy', class: 'thumb-img' }));
    watchImage(frame, item);
    return frame;
  }

  frame.append(el('span', { class: 'thumb-kind' }, [KIND_LABELS[item.kind] ?? item.kind]));
  return frame;
}

/** A small play mark, so a poster reads as video without relying on its frame. */
function markPlay(frame: HTMLElement): void {
  frame.append(el('span', { class: 'thumb-play', 'aria-hidden': 'true' }));
}

function watchImage(frame: HTMLElement, item: MediaItem): void {
  const image = frame.querySelector('img');
  image?.addEventListener(
    'error',
    () => {
      clear(frame);
      frame.append(el('span', { class: 'thumb-kind' }, [KIND_LABELS[item.kind] ?? item.kind]));
      if (item.kind === 'video') markPlay(frame);
    },
    { once: true },
  );
  if (item.kind === 'video') markPlay(frame);
}

/**
 * Rows ask for a poster once they are actually visible. A feed can hold
 * thousands of items and decoding all of them up front would be absurd.
 *
 * The row is what is observed rather than the tile inside it. An off-screen
 * row is not painted, so the tile has no box to measure, and the observer
 * would never say it had arrived.
 */
function queuePoster(rowNode: HTMLElement, frame: HTMLElement, item: MediaItem): void {
  const target = rowNode;
  const start = (): void => {
    unobserve(target);
    requestPoster(item.url, () => {
      const poster = cached(item.url);
      if (!poster) {
        frame.removeAttribute('data-pending');
        frame.append(el('span', { class: 'thumb-kind' }, ['VIDEO']));
        return;
      }
      frame.removeAttribute('data-pending');
      clear(frame);
      frame.append(el('img', { src: poster, alt: '', class: 'thumb-img' }));
      markPlay(frame);
    });
  };

  if (!observer) {
    start();
    return;
  }
  pending.set(target, start);
  observer.observe(target);
}

function unobserve(target: HTMLElement): void {
  observer?.unobserve(target);
  pending.delete(target);
}

const pending = new WeakMap<HTMLElement, () => void>();

let observer: IntersectionObserver | null = null;

function startObserver(): void {
  if (observer) return;
  observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const target = entry.target as HTMLElement;
        pending.get(target)?.();
      }
    },
    { root: listElement, rootMargin: '160px 0px' },
  );
}

/** Rows leaving the list must stop holding a pending generation. */
function releaseRow(node: HTMLElement): void {
  unobserve(node);
}

function meta(item: MediaItem): HTMLElement {
  const facts = [
    item.label,
    item.width && item.height ? `${item.width}x${item.height}` : undefined,
    item.duration ? duration(item.duration) : undefined,
    bytes(item.bytes),
    item.kind === 'stream' ? 'assembled on download' : undefined,
  ].filter(Boolean);

  const title = item.name ?? fileNameOf(item.url) ?? displayHost(item.url);

  const source = sourceLine(item);

  return el('div', { class: 'row-main' }, [
    el('div', { class: 'row-name', title }, [title]),
    el('div', { class: 'row-meta' }, [facts.join('  ·  ')]),
    ...(source ? [source] : []),
  ]);
}

/**
 * Who made it and where it lives. Every add-on gathers both, and the summary
 * line above has no room for either. This is the one line most people actually
 * want: it turns a row of files into a row of things somebody posted.
 */
function sourceLine(item: MediaItem): HTMLElement | null {
  const permalink = item.pageUrl;
  const who = item.author ?? item.album ?? item.track;
  if (!who && !permalink) return null;

  const line = el('div', { class: 'row-source' }, [who ?? '']);
  if (permalink) {
    line.append(
      el(
        'a',
        { class: 'row-link', href: permalink, target: '_blank', rel: 'noreferrer noopener' },
        ['Permalink'],
      ),
    );
  }
  return line;
}

function actions(item: MediaItem): HTMLElement {
  const copy = el(
    'button',
    {
      class: 'act-quiet',
      type: 'button',
      title: 'Copy the URL',
      'aria-label': `Copy the URL for ${item.name ?? item.url}`,
      onClick: () =>
        void navigator.clipboard.writeText(item.url).then(() => toast('URL copied')),
    },
    ['Copy'],
  );

  const save = el(
    'button',
    {
      class: item.protected ? 'act-quiet' : 'act-primary',
      type: 'button',
      disabled: item.protected === true,
      title: item.protected ? (item.protectedReason ?? 'Protected') : 'Download',
      'aria-label': item.protected
        ? `Cannot download ${item.name ?? item.url}: protected`
        : `Download ${item.name ?? item.url}`,
      onClick: () => void download([item]),
    },
    [item.protected ? 'Protected' : item.kind === 'stream' ? 'Assemble' : 'Save'],
  );

  /*
   * A web font is offered twice: as the file the server sent, and as a plain
   * TrueType one. Windows will not install WOFF2, so the second is the one
   * most people actually want, but the first is the byte-exact original.
   */
  const ttf =
    item.kind === 'font' && !item.protected && supportsFontConversion()
      ? el(
          'button',
          {
            class: 'button',
            type: 'button',
            title: 'Save as TrueType, which Windows can install',
            'aria-label': `Save ${item.name ?? item.url} as TrueType`,
            onClick: () => void saveAsTtf(item),
          },
          ['TTF'],
        )
      : null;

  return el('div', { class: 'row-actions' }, ttf ? [copy, save, ttf] : [copy, save]);
}

/**
 * The sandboxed converter only exists where the manifest declares one, which
 * Firefox's does not. Offering a button that cannot work is worse than not
 * offering it.
 */
function supportsFontConversion(): boolean {
  return Array.isArray(api.runtime.getManifest().sandbox?.pages);
}

async function saveAsTtf(item: MediaItem): Promise<void> {
  const filename = buildFilename(
    item,
    state.settings?.filenameTemplate ?? DEFAULT_TEMPLATE,
    state.settings?.folder ?? '',
    1,
  );
  try {
    await saveFontAsTtf(item.url, filename);
  } catch (error) {
    console.warn('[kidnap] font conversion failed', error);
    /* A failed conversion is worth saying out loud: the button did nothing
       visible otherwise, and the usual causes are all user-fixable. */
    toast(error instanceof Error ? error.message : 'The font could not be converted.');
  }
}

function describeItem(item: MediaItem): string {
  return `${item.kind}, ${item.name ?? item.url}`;
}

function renderQueue(): HTMLElement | null {
  const active = [...state.jobs.streams, ...state.jobs.direct].filter(
    (job) => job.state !== 'done',
  );
  if (active.length === 0) return null;

  const box = el('div', {
    class: 'queue',
    role: 'status',
    'aria-label': 'Downloads in progress',
  });
  for (const job of active) {
    /* Only a stream reports progress. A direct download is handed to the
       browser, which owns its own progress, so the bar is indeterminate. */
    const stream = 'progress' in job ? job : undefined;
    const detail = stream
      ? `${stateWord(stream.state)}${stream.detail ? `, ${stream.detail}` : ''}`
      : stateWord(job.state);

    const fill = el('div', {
      class: 'bar-fill',
      'data-indeterminate': stream ? undefined : true,
    });
    if (stream) fill.style.width = `${Math.round(stream.progress * 100)}%`;

    box.append(
      el('div', { class: 'queue-row' }, [
        el('div', {}, [
          el('div', { class: 'queue-name', title: job.filename }, [job.filename]),
          el('div', { class: 'queue-detail' }, [detail]),
          el('div', { class: 'bar-track' }, [fill]),
        ]),
        el(
          'button',
          {
            class: 'act-quiet',
            type: 'button',
            'aria-label': `Cancel ${job.filename}`,
            onClick: () => void request('job:cancel', { id: job.id }),
          },
          ['Cancel'],
        ),
      ]),
    );
  }
  return box;
}

function stateWord(state: DirectJob['state'] | StreamJob['state']): string {
  switch (state) {
    case 'queued':
      return 'Waiting';
    case 'running':
    case 'fetching':
      return 'Downloading';
    case 'done':
      return 'Done';
    case 'failed':
      return 'Failed';
    case 'canceled':
      return 'Canceled';
    default:
      return 'Working';
  }
}

/**
 * Saving splits by kind on purpose. A manifest is not a file the browser can
 * save usefully, so handing an .m3u8 to the download manager would leave the
 * user with a playlist they cannot play. Streams go to the assembler instead.
 */
export async function download(items: MediaItem[]): Promise<void> {
  if (items.length === 0) return;

  const streams = items.filter((item) => item.kind === 'stream');
  const files = items.filter((item) => item.kind !== 'stream');

  let queued = 0;
  if (files.length > 0) {
    queued += (await request('download:direct', { items: files })).queued;
  }
  for (const item of streams) {
    await request('download:stream', { item });
    queued += 1;
  }

  toast(
    queued > 0 ? `Queued ${queued} item${queued === 1 ? '' : 's'}` : 'Nothing new to download',
  );
  await refresh();
}

async function downloadAll(items: MediaItem[]): Promise<void> {
  await download(items);
}

async function copyUrls(items: MediaItem[]): Promise<void> {
  await navigator.clipboard.writeText(items.map((item) => item.url).join('\n'));
  toast(`Copied ${items.length} URL${items.length === 1 ? '' : 's'}`);
}

async function copyAll(items: MediaItem[]): Promise<void> {
  await copyUrls(items);
}

function onSaved(settings: Settings): void {
  state.settings = settings;
  applyTheme(settings.theme);
  render();
}

addEventListener('pagehide', releaseAll);

applyTheme('system');
startObserver();
render();
void boot();

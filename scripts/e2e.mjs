/**
 * The end-to-end harness.
 *
 *   node scripts/e2e.mjs
 *
 * It builds nothing itself: run `npm run build` first. It serves a page with
 * media on it, loads the built extension into a real Chromium, and drives it
 * the way a person would: open the panel, look at the rows, filter them, open
 * a preview, change a setting, point at a picture, and save a file.
 *
 * Nothing here needs an account, a cookie jar or a live site. The page is
 * served from a local server and the media is generated, so the result is the
 * same on every run and on every machine.
 */

import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { encodePng } from './lib/png.mjs';

const root = resolve(import.meta.dirname, '..');
/*
 * The build to test. It can be pointed at an unpacked release archive, so the
 * bytes people actually download are tested rather than the local build.
 */
const dist = process.env.KIDNAP_DIST ?? resolve(root, 'dist');
const artifacts = resolve(root, 'artifacts');

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  ${detail}` : ''}`);
  if (!ok) failures += 1;
};

/**
 * Waits for a condition to hold, because most of what the extension does is
 * not instantaneous and a check that samples once is a check that is sometimes
 * wrong.
 */
async function waitFor(probe, timeout = 5000) {
  const until = Date.now() + timeout;
  for (;;) {
    const value = await probe();
    if (value) return value;
    if (Date.now() > until) return null;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}

/* The fixture site ------------------------------------------------------- */

/** A picture with enough color in it to tell from a blank tile. */
function photo(width, height) {
  const pixels = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      const inCircle = Math.hypot(x - width / 2, y - height / 2) < height / 3;
      pixels[i] = inCircle ? 240 : 30;
      pixels[i + 1] = inCircle ? 70 : 90;
      pixels[i + 2] = inCircle ? 110 : 180;
      pixels[i + 3] = 255;
    }
  }
  return encodePng(width, height, pixels);
}

/** A half second of a tone, as a WAV file. */
function tone(seconds = 0.5, rate = 8000) {
  const samples = Math.floor(seconds * rate);
  const data = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i += 1) {
    const value = Math.round(Math.sin((i / rate) * 2 * Math.PI * 440) * 12000);
    data.writeInt16LE(value, i * 2);
  }
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

const PAGE = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Kidnap fixture page</title>
    <meta property="og:image" content="/photo.png" />
    <style>
      body { font: 14px system-ui; margin: 0; padding: 16px; background: #fbfbfd; }
      .tile { width: 240px; height: 140px; background-image: url('/tile.png'); }
    </style>
  </head>
  <body>
    <h1>Media on this page</h1>
    <img id="hero" src="/photo.png" alt="a circle" width="320" height="180" />
    <video id="clip" src="/clip.webm" poster="/poster.png" width="320" height="180"></video>
    <audio id="sound" src="/sound.wav" controls></audio>
    <div class="tile"></div>
    <img id="lazy" data-src="/lazy.png" alt="lazy" />
    <a id="notes" href="/notes.txt" download>notes</a>
    <a id="magnet" href="magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567&amp;dn=E2E+fixture+torrent">magnet</a>
    <a id="torrent" href="/fixture.torrent">torrent</a>
    <script>
      /* A file the page asks for and never puts in the document. Only the
         network observer can find this one. */
      const hidden = new Image();
      hidden.src = '/fetched.png';
      /* A JSON endpoint, for the add-on chain. It is asked for a moment after
         the page has loaded, the way an application asks for its feed. The
         delay keeps this check about the chain rather than about delivery
         timing: Chromium hands the hook over natively, Firefox still loads it
         as a script, and a request in the very first moments of a page can be
         missed there by design. */
      setTimeout(() => fetch('/api/media').then((r) => r.json()).catch(() => {}), 1200);
    </script>
  </body>
</html>
`;

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.png': 'image/png',
  '.webm': 'video/webm',
  '.wav': 'audio/wav',
  '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.torrent': 'application/x-bittorrent',
};

function serve(directory) {
  const seen = new Map();
  const server = createServer((request, response) => {
    const path = (request.url ?? '/').split('?')[0];
    seen.set(path, (seen.get(path) ?? 0) + 1);
    const file = path === '/' ? 'index.html' : path.replace(/^\//, '');
    if (file === 'favicon.ico') {
      response.writeHead(204).end();
      return;
    }
    if (file === 'api/media') {
      const host = request.headers.host ?? '127.0.0.1';
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(
        JSON.stringify({
          items: [
            {
              id: 'post-1',
              title: 'A clip from the api',
              video: { url: `http://${host}/api/clip.mp4`, width: 1280, height: 720 },
            },
          ],
        }),
      );
      return;
    }
    if (file === 'api/clip.mp4') {
      response.writeHead(200, { 'content-type': 'video/webm' });
      response.end(readFileSync(join(directory, 'clip.webm')));
      return;
    }
    const full = join(directory, file);
    if (!existsSync(full)) {
      response.writeHead(404).end('not found');
      return;
    }
    const extension = full.slice(full.lastIndexOf('.'));
    response.writeHead(200, {
      'content-type': TYPES[extension] ?? 'application/octet-stream',
      'cache-control': 'no-store',
    });
    response.end(readFileSync(full));
  });
  return new Promise((done) => {
    server.listen(0, '127.0.0.1', () => done({ server, port: server.address().port, seen }));
  });
}

/**
 * Records a short clip with the browser itself.
 *
 * A real video file is what the poster path needs, and there is no encoder
 * here to make one. The browser can record itself, so it does.
 */
async function recordClip(browser, directory) {
  const context = await browser.newContext({
    recordVideo: { dir: directory, size: { width: 320, height: 180 } },
  });
  const page = await context.newPage();
  await page.setContent(
    `<body style="margin:0;background:#101014">
       <div id="mover" style="width:120px;height:120px;border-radius:60px;background:#ff5c7a"></div>
       <script>
         let i = 0;
         setInterval(() => {
           i += 1;
           mover.style.transform = 'translateX(' + (i * 12) % 180 + 'px)';
           mover.style.background = 'rgb(' + (i * 9) % 255 + ', 92, 122)';
         }, 120);
       </script>
     </body>`,
  );
  await page.waitForTimeout(2200);
  const video = page.video();
  await context.close();
  const recorded = await video.path();
  const bytes = readFileSync(recorded);
  writeFileSync(join(directory, 'clip.webm'), bytes);
  return bytes.length;
}

/* The run ----------------------------------------------------------------- */

const site = mkdtempSync(join(tmpdir(), 'kidnap-site-'));
const downloads = mkdtempSync(join(tmpdir(), 'kidnap-downloads-'));

writeFileSync(join(site, 'index.html'), PAGE);
writeFileSync(join(site, 'photo.png'), photo(320, 180));
writeFileSync(join(site, 'poster.png'), photo(160, 90));
writeFileSync(join(site, 'tile.png'), photo(60, 60));
writeFileSync(join(site, 'lazy.png'), photo(100, 100));
writeFileSync(join(site, 'fetched.png'), photo(200, 120));
writeFileSync(join(site, 'sound.wav'), tone());
writeFileSync(join(site, 'notes.txt'), 'a note\n');
/* A real torrent captured from a live release, so the preview parses
   something a BitTorrent tool would recognise, not a hand-made shape. */
copyFileSync(
  resolve(root, 'tests/fixtures/ubuntu-24.04.3-desktop-amd64.iso.torrent'),
  join(site, 'fixture.torrent'),
);

const { server, port, seen } = await serve(site);
const origin = `http://127.0.0.1:${port}`;

const browser = await chromium.launch({ headless: true });
await recordClip(browser, site);
await browser.close();

const context = await chromium.launchPersistentContext(
  mkdtempSync(join(tmpdir(), 'kidnap-profile-')),
  {
    headless: false,
    args: [
      `--disable-extensions-except=${dist}`,
      `--load-extension=${dist}`,
      // Chrome 137 and later ignore --load-extension unless this is turned off.
      '--disable-features=DisableLoadExtensionCommandLineSwitch',
      '--no-first-run',
      '--no-default-browser-check',
    ],
    downloadsPath: downloads,
    viewport: { width: 1280, height: 900 },
  },
);

const consoleErrors = [];

try {
  let [worker] = context.serviceWorkers();
  if (!worker) worker = await context.waitForEvent('serviceworker', { timeout: 20_000 });
  check(
    'the service worker started',
    Boolean(worker),
    worker?.url().split('/').slice(-2).join('/') ?? '',
  );
  const extensionId = new URL(worker.url()).host;

  const page = await context.newPage();
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });

  /*
   * The worker is woken before the page opens. A service worker that has been
   * idle is suspended, and a response event that arrives while it is starting
   * is missed, so the observer is given a moment to be listening.
   */
  await worker.evaluate(() => chrome.runtime.getPlatformInfo());
  await page.goto(`${origin}/index.html`, { waitUntil: 'load' });
  await page.waitForTimeout(2500);

  const tabId = await worker.evaluate(
    async () => (await chrome.tabs.query({ url: ['http://127.0.0.1/*'] }))[0]?.id,
  );
  check('the page under test has a tab', typeof tabId === 'number', `tab ${tabId}`);

  const early = await worker.evaluate(async () => {
    const all = await chrome.storage.session.get(null);
    return Object.entries(all)
      .filter(([key]) => key.startsWith('m:'))
      .map(([, item]) => `${item.detector} ${item.url}`);
  });
  console.log(`      found on the page: ${early.length} items`);
  console.log(`      requests so far: ${JSON.stringify([...seen.entries()])}`);

  const panel = await context.newPage();
  panel.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(`panel: ${message.text()}`);
  });
  await panel.goto(`chrome-extension://${extensionId}/panel/index.html?tabId=${tabId}`);
  await panel.waitForTimeout(3000);

  const listed = await panel.evaluate(() => {
    const rows = [...document.querySelectorAll('.row')];
    return {
      count: rows.length,
      names: rows.map((row) => row.querySelector('.row-name')?.textContent ?? ''),
      kinds: rows.map((row) => row.querySelector('.thumb')?.getAttribute('data-kind') ?? ''),
      header: document.querySelector('.count')?.textContent ?? '',
      empty: document.querySelector('.state-title')?.textContent ?? '',
    };
  });
  check('the panel lists media from the page', listed.count > 0, `${listed.count} rows`);
  check(
    'the list holds an image, a video and a file',
    ['image', 'video', 'document'].every((kind) => listed.kinds.includes(kind)),
    listed.kinds.join(','),
  );
  check(
    'the list holds the torrent pointers',
    listed.kinds.includes('torrent') && listed.names.includes('E2E fixture torrent'),
    listed.kinds.join(','),
  );

  const detectors = await waitFor(async () => {
    const list = await worker.evaluate(async () => {
      const all = await chrome.storage.session.get(null);
      return Object.entries(all)
        .filter(([key]) => key.startsWith('m:'))
        .map(([, item]) => item.detector);
    });
    return list.includes('network') ? list : null;
  });
  check(
    'the network observer finds a file the page never puts in the document',
    detectors !== null,
    (detectors ?? []).join(','),
  );

  /* The add-on chain: a user add-on, a JSON endpoint, and a rule that reads a
     media URL out of the response. The message is sent from the panel,
     because a service worker does not receive its own runtime messages. */
  const addonSaved = await panel.evaluate(async () => {
    const response = await new Promise((done) =>
      chrome.runtime.sendMessage(
        {
          to: 'settings:set',
          payload: {
            userAddons: [
              {
                id: 'fixture',
                name: 'Fixture',
                hosts: ['127.0.0.1'],
                apiPaths: ['/api/media'],
                rules: [
                  {
                    at: 'items[].video',
                    media: { url: 'url', width: 'width', height: 'height', title: '^title' },
                  },
                ],
              },
            ],
          },
        },
        (value) => done(value),
      ),
    );
    return { ok: response?.ok === true, addons: response?.value?.userAddons?.length ?? 0 };
  });
  check(
    'an add-on the user pasted in is saved',
    addonSaved.ok && addonSaved.addons === 1,
    JSON.stringify(addonSaved),
  );

  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(2500);
  await panel.reload({ waitUntil: 'load' });
  await panel.waitForTimeout(2500);

  const addons = await panel.evaluate(() =>
    [...document.querySelectorAll('.row')].map((row) => ({
      name: row.querySelector('.row-name')?.textContent ?? '',
      kind: row.querySelector('.thumb')?.getAttribute('data-kind') ?? '',
    })),
  );
  check(
    'an add-on the user pasted in reads its own endpoint',
    addons.some((row) => row.name === 'A clip from the api' && row.kind === 'video'),
    addons.map((row) => row.name).join(' | '),
  );

  const stored = await worker.evaluate(async () => {
    const all = await chrome.storage.session.get(null);
    return Object.entries(all)
      .filter(([key]) => key.startsWith('m:'))
      .map(([, item]) => `${item.detector} ${item.url}`);
  });
  console.log(`      stored: ${stored.join(' | ')}`);
  console.log(`      requests: ${JSON.stringify([...seen.entries()])}`);

  const detected = await worker.evaluate(() => globalThis.__kidnapDiag?.stored ?? 0);
  check('the background stored what it detected', detected > 0, `${detected} stored`);

  /* Filtering */
  const filtered = await panel.evaluate(async () => {
    const before = document.querySelectorAll('.row').length;
    const button = [...document.querySelectorAll('.tab')].find((tab) =>
      /^Images/.test(tab.textContent ?? ''),
    );
    if (!button) return { error: 'no Images tab' };
    button.click();
    await new Promise((resolve) => setTimeout(resolve, 300));
    return {
      before,
      after: document.querySelectorAll('.row').length,
      kinds: [...document.querySelectorAll('.thumb')].map((t) => t.getAttribute('data-kind')),
    };
  });
  check(
    'a filter narrows the list to one kind',
    filtered.kinds?.every((kind) => kind === 'image') === true &&
      filtered.after < filtered.before,
    `${filtered.before} -> ${filtered.after}`,
  );

  /* Back to everything */
  await panel.evaluate(async () => {
    const button = [...document.querySelectorAll('.tab')].find((tab) =>
      /^All/.test(tab.textContent ?? ''),
    );
    button?.click();
    await new Promise((resolve) => setTimeout(resolve, 300));
  });

  /* The preview sheet */
  const preview = await panel.evaluate(async () => {
    const opener = document.querySelector('.row-open');
    if (!opener) return { error: 'no row to open' };
    opener.click();
    await new Promise((resolve) => setTimeout(resolve, 600));
    const sheet = document.querySelector('dialog.sheet');
    return {
      open: Boolean(sheet),
      modal: sheet?.matches(':modal') ?? false,
      title: sheet?.querySelector('.sheet-title')?.textContent ?? '',
    };
  });
  check(
    'a preview sheet opens as a modal dialog',
    preview.open && preview.modal,
    preview.title,
  );

  await panel.keyboard.press('Escape');
  await panel.waitForTimeout(400);
  const closed = await panel.evaluate(() => document.querySelector('dialog.sheet') === null);
  check('Escape closes it', closed);

  /* The torrent previews: a .torrent is fetched once and parsed, and a magnet
     needs no fetch at all. The parsed name is the proof the metadata is real --
     it comes from inside the bencode, not from the URL. */
  const torrentPreview = await panel.evaluate(async () => {
    const rows = [...document.querySelectorAll('.row')];
    const row = rows.find(
      (r) => r.querySelector('.row-name')?.textContent === 'fixture.torrent',
    );
    const opener = row?.querySelector('.row-open');
    if (!opener) return { error: 'no torrent row' };
    opener.click();
    for (let i = 0; i < 25; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 200));
      if (document.querySelector('dialog.sheet .torrent-view')) break;
    }
    const view = document.querySelector('dialog.sheet .torrent-view');
    return {
      name: view?.querySelector('.meta dd')?.textContent ?? '',
      hash: view?.querySelector('.torrent-hash')?.textContent ?? '',
      note: view?.querySelector('.torrent-note')?.textContent ?? '',
    };
  });
  check(
    'a .torrent previews its parsed metadata and info hash',
    torrentPreview.name === 'ubuntu-24.04.3-desktop-amd64.iso' &&
      /^[0-9a-f]{40}$/.test(torrentPreview.hash ?? '') &&
      (torrentPreview.note ?? '').includes('torrent client'),
    `${torrentPreview.name} ${torrentPreview.hash || torrentPreview.error || ''}`,
  );
  await panel.keyboard.press('Escape');
  await panel.waitForTimeout(400);

  const magnetPreview = await panel.evaluate(async () => {
    const rows = [...document.querySelectorAll('.row')];
    const row = rows.find(
      (r) => r.querySelector('.row-name')?.textContent === 'E2E fixture torrent',
    );
    const opener = row?.querySelector('.row-open');
    if (!opener) return { error: 'no magnet row' };
    opener.click();
    await new Promise((resolve) => setTimeout(resolve, 400));
    return { hash: document.querySelector('dialog.sheet .torrent-hash')?.textContent ?? '' };
  });
  check(
    'a magnet previews without fetching anything',
    magnetPreview.hash === '0123456789abcdef0123456789abcdef01234567',
    magnetPreview.hash || magnetPreview.error || '',
  );
  await panel.keyboard.press('Escape');
  await panel.waitForTimeout(400);

  /* The settings sheet */
  const settingsUi = await panel.evaluate(async () => {
    const button = [...document.querySelectorAll('button')].find((b) =>
      /settings/i.test(b.getAttribute('aria-label') ?? ''),
    );
    if (!button) return { error: 'no settings button' };
    button.click();
    await new Promise((resolve) => setTimeout(resolve, 500));
    return {
      open: Boolean(document.querySelector('dialog.sheet')),
      controls: document.querySelectorAll('dialog.sheet input, dialog.sheet select').length,
    };
  });
  check(
    'the settings sheet opens with its controls',
    settingsUi.open === true && (settingsUi.controls ?? 0) > 0,
    `${settingsUi.controls} controls`,
  );

  const saved = await panel.evaluate(async () => {
    const select = document.querySelector('dialog.sheet select');
    if (!select) return { error: 'no select' };
    select.value = 'strict';
    select.dispatchEvent(new Event('change'));
    const button = [...document.querySelectorAll('dialog.sheet button')].find(
      (b) => b.textContent?.trim() === 'Save',
    );
    button?.click();
    await new Promise((resolve) => setTimeout(resolve, 600));
    const response = await new Promise((done) =>
      chrome.runtime.sendMessage({ to: 'settings:get' }, (value) => done(value)),
    );
    return {
      strictness: response?.value?.strictness,
      closed: !document.querySelector('dialog.sheet'),
    };
  });
  check('a setting is written and read back', saved.strictness === 'strict', saved.strictness);

  /* The theme */
  const theme = await panel.evaluate(async () => {
    const before = document.documentElement.getAttribute('data-theme');
    const button = [...document.querySelectorAll('button')].find((b) =>
      /^Theme/.test(b.getAttribute('aria-label') ?? ''),
    );
    button?.click();
    await new Promise((resolve) => setTimeout(resolve, 400));
    return { before, after: document.documentElement.getAttribute('data-theme') };
  });
  check(
    'the theme toggle changes the document',
    theme.after !== theme.before,
    `${theme.before} -> ${theme.after}`,
  );

  /* The picker */
  const picker = await panel.evaluate(async () => {
    const button = [...document.querySelectorAll('button')].find((b) =>
      /point at a picture/i.test(b.getAttribute('aria-label') ?? ''),
    );
    if (!button) return { error: 'no picker button' };
    button.click();
    await new Promise((resolve) => setTimeout(resolve, 300));
    /* The bar is redrawn when the picker arms, so the button is looked up
       again rather than holding on to the node that was clicked. */
    const armed = [...document.querySelectorAll('button')].find((b) =>
      /point at a picture/i.test(b.getAttribute('aria-label') ?? ''),
    );
    return { on: armed?.getAttribute('aria-pressed') };
  });
  check('the picker arms', picker.on === 'true', picker.on);

  await page.hover('#hero');
  await page.waitForTimeout(800);
  const picked = await panel.evaluate(() => document.querySelectorAll('.row-pick').length);
  check('pointing at a picture lights up its row', picked > 0, `${picked} rows lit`);

  /* The list must hold its scroll across renders. The panel re-renders on a
     two-second poll and on every detection burst, so a render that detached
     the list would snap the user back to the top within seconds of any
     scroll. Two picker toggles force two renders; the poll adds a third. */
  await panel.setViewportSize({ width: 800, height: 420 });
  await panel.waitForTimeout(400);
  const scroll = await panel.evaluate(async () => {
    const list = document.querySelector('.list');
    if (!list) return { error: 'no list' };
    list.scrollTop = 220;
    const before = list.scrollTop;
    const togglePicker = async () => {
      const button = [...document.querySelectorAll('button')].find((b) =>
        /point at a picture/i.test(b.getAttribute('aria-label') ?? ''),
      );
      button?.click();
      await new Promise((resolve) => setTimeout(resolve, 150));
    };
    await togglePicker();
    await togglePicker();
    await new Promise((resolve) => setTimeout(resolve, 2400));
    return { before, after: list.scrollTop };
  });
  check(
    'the list holds its scroll across renders',
    (scroll.before ?? 0) >= 200 && Math.abs((scroll.after ?? 0) - (scroll.before ?? 0)) < 5,
    `scrollTop ${scroll.before} -> ${scroll.after}`,
  );
  await panel.setViewportSize({ width: 1280, height: 900 });
  await panel.waitForTimeout(300);

  /* Saving a file */
  const savedFile = await panel.evaluate(async (id) => {
    const rows = [...document.querySelectorAll('.row')];
    const image = rows.find(
      (row) => row.querySelector('.thumb')?.getAttribute('data-kind') === 'image',
    );
    const button = [...(image?.querySelectorAll('button') ?? [])].find((b) =>
      /^Download /.test(b.getAttribute('aria-label') ?? ''),
    );
    if (!button) return { error: 'no download button' };
    button.click();
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const response = await new Promise((done) =>
      chrome.runtime.sendMessage({ to: 'jobs:get', payload: { tabId: id } }, (value) =>
        done(value),
      ),
    );
    return { jobs: response?.value?.direct ?? [] };
  }, tabId);
  const finished = (savedFile.jobs ?? []).some((job) => job.state === 'done');
  check(
    'a direct download reaches the browser',
    finished,
    JSON.stringify(savedFile.jobs ?? []),
  );

  await panel.waitForTimeout(1500);
  const files = readdirSync(downloads).filter((name) => !name.endsWith('.crdownload'));
  check('the file lands in the download folder', files.length > 0, files.join(', '));

  /* The export */
  const exported = await panel.evaluate(async () => {
    const button = [...document.querySelectorAll('button')].find((b) =>
      /export/i.test(b.getAttribute('aria-label') ?? ''),
    );
    button?.click();
    await new Promise((resolve) => setTimeout(resolve, 400));
    return document.querySelector('.toast')?.textContent ?? '';
  });
  check('the list exports', exported.startsWith('Exported'), exported);

  /* Pictures of the panel, so the result can be looked at rather than only
     counted. */
  mkdirSync(artifacts, { recursive: true });
  await panel.screenshot({ path: join(artifacts, 'panel.png') });
  await panel.evaluate(async () => {
    const button = [...document.querySelectorAll('button')].find((b) =>
      /^Theme/.test(b.getAttribute('aria-label') ?? ''),
    );
    button?.click();
    await new Promise((resolve) => setTimeout(resolve, 400));
  });
  await panel.screenshot({ path: join(artifacts, 'panel-dark.png') });
  await panel.evaluate(async () => {
    const opener = document.querySelector('.row-open');
    opener?.click();
    await new Promise((resolve) => setTimeout(resolve, 800));
  });
  await panel.screenshot({ path: join(artifacts, 'panel-sheet.png') });
  await panel.keyboard.press('Escape');
  await panel.waitForTimeout(300);

  /* The panel is a narrow surface in practice, so it is measured at that
     width as well. */
  await panel.setViewportSize({ width: 360, height: 800 });
  await panel.waitForTimeout(600);
  const narrow = await panel.evaluate(() => ({
    overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    width: document.documentElement.clientWidth,
  }));
  check(
    'the panel does not scroll sideways at 360px',
    narrow.overflow === false,
    `${narrow.width}px`,
  );
  await panel.screenshot({ path: join(artifacts, 'panel-narrow.png') });

  check(
    'no errors were logged',
    consoleErrors.length === 0,
    consoleErrors.slice(0, 3).join(' | '),
  );
} finally {
  await context.close();
  server.close();
}

console.log(failures === 0 ? '\nall checks passed' : `\n${failures} check(s) failed`);
process.exit(failures === 0 ? 0 : 1);

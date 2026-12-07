/**
 * Captures the documentation screenshots from the built extension.
 *
 *   npm run build && npm run screenshots
 *
 * It serves a small fixture page, loads the build into a real Chromium, opens
 * the panel at the width a side panel actually has, and photographs it in the
 * states worth showing: the list in both themes, a preview sheet with its
 * quality picker, the settings sheet, and the narrow layout.
 *
 * The screenshots are committed under docs/images, so the fixture has to stay
 * free of anything personal and the run has to be reproducible.
 */

import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { encodePng } from './lib/png.mjs';

const root = resolve(import.meta.dirname, '..');
const dist = resolve(root, 'dist');
const out = resolve(root, 'docs/images');

/** A picture with enough colour in it to tell from a blank tile. */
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
    data.writeInt16LE(Math.round(Math.sin((i / rate) * 2 * Math.PI * 440) * 12000), i * 2);
  }
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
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
    <title>Kidnap screenshots</title>
    <meta property="og:image" content="/photo.png" />
    <style>
      body { font: 14px system-ui; margin: 0; padding: 16px; }
      .tile { width: 240px; height: 140px; background-image: url('/tile.png'); }
    </style>
  </head>
  <body>
    <h1>A page with media on it</h1>
    <img src="/photo.png" alt="A circle on a dark field" width="320" height="180" />
    <img src="/poster.png" alt="Smaller sample" />
    <video src="/clip.webm" poster="/poster.png" width="320" height="180"></video>
    <audio src="/sound.wav" controls></audio>
    <div class="tile"></div>
    <a href="/notes.txt" download>notes</a>
    <a href="/sample.torrent">a torrent</a>
    <a href="magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567&amp;dn=Sample+torrent">magnet</a>
    <script>
      setTimeout(() => fetch('/api/media').then((r) => r.json()).catch(() => {}), 1200);
    </script>
  </body>
</html>
`;

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.png': 'image/png',
  '.wav': 'audio/wav',
  '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webm': 'video/webm',
  '.torrent': 'application/x-bittorrent',
};

function serve(directory) {
  const server = createServer((request, response) => {
    const path = (request.url ?? '/').split('?')[0];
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
              title: 'Golden hour over the ridge',
              author: 'Ava Field',
              page: 'https://example.com/posts/1',
              image: { url: `http://${host}/poster.png`, width: 320, height: 180 },
              video: {
                duration: 74,
                variants: [
                  {
                    url: `http://${host}/api/clip-720.mp4`,
                    width: 1280,
                    height: 720,
                    bitrate: 832000,
                    type: 'video/mp4',
                  },
                  {
                    url: `http://${host}/api/clip-1080.mp4`,
                    width: 1920,
                    height: 1080,
                    bitrate: 2176000,
                    type: 'video/mp4',
                  },
                ],
              },
            },
          ],
        }),
      );
      return;
    }
    if (file.startsWith('api/clip-')) {
      /* Enough bytes to look like a video to the row; the preview only has to
         show that it has several renditions. */
      response.writeHead(200, { 'content-type': 'video/mp4' });
      response.end(Buffer.alloc(2048, 0));
      return;
    }
    const full = join(directory, file);
    const extension = full.slice(full.lastIndexOf('.'));
    try {
      const body = readFileSync(full);
      response.writeHead(200, {
        'content-type': TYPES[extension] ?? 'application/octet-stream',
        'cache-control': 'no-store',
      });
      response.end(body);
    } catch {
      response.writeHead(404).end('not found');
    }
  });
  return new Promise((done) => {
    server.listen(0, '127.0.0.1', () => done({ server, port: server.address().port }));
  });
}

const ADDON = {
  id: 'fixture',
  name: 'Fixture',
  hosts: ['127.0.0.1'],
  apiPaths: ['/api/media'],
  rules: [
    {
      at: 'items[].video.variants[]',
      media: {
        url: 'url',
        mime: 'type',
        width: 'width',
        height: 'height',
        bitrate: 'bitrate',
        group: '^^id',
        caption: '^^title',
        author: '^^author',
        postUrl: { template: '{page}', values: { page: '^^page' } },
      },
    },
    {
      at: 'items[].image',
      media: {
        url: 'url',
        width: 'width',
        height: 'height',
        group: '^id',
        caption: '^title',
        author: '^author',
        postUrl: { template: '{page}', values: { page: '^page' } },
      },
    },
  ],
};

const site = mkdtempSync(join(tmpdir(), 'kidnap-shots-'));
const downloads = mkdtempSync(join(tmpdir(), 'kidnap-shots-dl-'));

writeFileSync(join(site, 'index.html'), PAGE);
writeFileSync(join(site, 'photo.png'), photo(320, 180));
writeFileSync(join(site, 'poster.png'), photo(160, 90));
writeFileSync(join(site, 'tile.png'), photo(60, 60));
writeFileSync(join(site, 'sound.wav'), tone());
writeFileSync(join(site, 'notes.txt'), 'a note\n');
writeFileSync(join(site, 'clip.webm'), Buffer.alloc(1024, 0));
copyFileSync(
  resolve(root, 'tests/fixtures/ubuntu-24.04.3-desktop-amd64.iso.torrent'),
  join(site, 'sample.torrent'),
);

const { server, port } = await serve(site);
const origin = `http://127.0.0.1:${port}`;

const context = await chromium.launchPersistentContext(
  mkdtempSync(join(tmpdir(), 'kidnap-shots-profile-')),
  {
    headless: false,
    args: [
      `--disable-extensions-except=${dist}`,
      `--load-extension=${dist}`,
      '--disable-features=DisableLoadExtensionCommandLineSwitch',
      '--no-first-run',
      '--no-default-browser-check',
    ],
    downloadsPath: downloads,
    viewport: { width: 420, height: 900 },
  },
);

try {
  let [worker] = context.serviceWorkers();
  if (!worker) worker = await context.waitForEvent('serviceworker', { timeout: 20_000 });
  const extensionId = new URL(worker.url()).host;

  await worker.evaluate(() => chrome.runtime.getPlatformInfo());

  const page = await context.newPage();
  await page.goto(`${origin}/index.html`, { waitUntil: 'load' });
  await page.waitForTimeout(1500);

  const tabId = await worker.evaluate(
    async () => (await chrome.tabs.query({ url: ['http://127.0.0.1/*'] }))[0]?.id,
  );

  const panel = await context.newPage();
  await panel.setViewportSize({ width: 400, height: 900 });
  await panel.goto(`chrome-extension://${extensionId}/panel/index.html?tabId=${tabId}`);

  /* The add-on has to be saved and the page reloaded before the hook watches
     its endpoint, exactly as a user would do it. */
  await panel.evaluate(async (addon) => {
    await new Promise((done) =>
      chrome.runtime.sendMessage(
        { to: 'settings:set', payload: { userAddons: [addon] } },
        done,
      ),
    );
  }, ADDON);
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(2500);
  await panel.reload({ waitUntil: 'load' });
  await panel.waitForFunction(() => document.querySelectorAll('.row').length >= 8, null, {
    timeout: 15_000,
  });
  await panel.waitForTimeout(1200);

  const shot = async (name) => {
    await panel.screenshot({ path: join(out, name) });
    console.log(`docs/images/${name}`);
  };

  const theme = async (wanted) => {
    for (let i = 0; i < 4; i += 1) {
      const current = await panel.evaluate(() =>
        document.documentElement.getAttribute('data-theme'),
      );
      if (current === wanted) return;
      await panel.evaluate(() => {
        const button = [...document.querySelectorAll('button')].find((b) =>
          /^Theme/.test(b.getAttribute('aria-label') ?? ''),
        );
        button?.click();
      });
      await panel.waitForTimeout(300);
    }
  };

  await theme('light');
  await shot('panel.png');

  await theme('dark');
  await shot('panel-dark.png');

  /* A preview sheet for a row that has several renditions, so the quality
     picker is in the picture. */
  await panel.evaluate(async () => {
    const rows = [...document.querySelectorAll('.row')];
    for (const row of rows) {
      row.querySelector('.row-open')?.click();
      await new Promise((r) => setTimeout(r, 150));
      const sheet = document.querySelector('dialog.sheet');
      if (sheet?.querySelector('select')) return;
      sheet?.close();
      await new Promise((r) => setTimeout(r, 50));
    }
  });
  await panel.waitForTimeout(600);
  await shot('panel-sheet.png');
  await panel.keyboard.press('Escape');
  await panel.waitForTimeout(300);

  await panel.evaluate(() => {
    const button = [...document.querySelectorAll('button')].find((b) =>
      /settings/i.test(b.getAttribute('aria-label') ?? ''),
    );
    button?.click();
  });
  await panel.waitForTimeout(500);
  await shot('panel-settings.png');
  await panel.keyboard.press('Escape');
  await panel.waitForTimeout(300);

  await theme('light');
  await panel.setViewportSize({ width: 320, height: 800 });
  await panel.waitForTimeout(500);
  await shot('panel-narrow.png');
} finally {
  await context.close();
  server.close();
}

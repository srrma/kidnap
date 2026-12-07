# Development

## Setup

```bash
npm install
npm run verify
```

`npm install` needs `--legacy-peer-deps`, which `.npmrc` already sets: npm 10.9
crashes resolving vitest 4's optional peer graph. Remove the flag once that is
fixed upstream.

For the end-to-end run, Playwright's Chromium has to exist once:

```bash
npx playwright install chromium
```

## Scripts

| Command                 | What it does                                                      |
| ----------------------- | ----------------------------------------------------------------- |
| `npm run build`         | The Chromium build into `dist/`.                                  |
| `npm run build:firefox` | The Firefox build, from the same source plus a manifest overlay.  |
| `npm run watch`         | Rebuild on change.                                                |
| `npm run verify`        | Typecheck, lint, unit tests, contrast, links, build, budget.      |
| `npm run e2e`           | Drives the built extension in a real Chromium. Run a build first. |
| `npm run screenshots`   | Regenerates the documentation screenshots. Run a build first.     |
| `npm run icons`         | Regenerates the icon set from code.                               |
| `npm run contrast`      | Checks every text pairing against WCAG AA.                        |

## What verify and e2e prove

`npm run verify` proves the rules are right. `npm run e2e` proves the product
is: it serves its own page from a local server, loads the built extension into
a real Chromium, and drives the panel the way a person would -- filtering,
previewing, changing a setting, pointing the picker at a picture, saving a
file. It ends with a file in the download folder and an add-on reading a JSON
endpoint. It needs no account and no live site, so it is reproducible.

The page hook is held to an 8 KB gzipped budget, because it is injected into
every page on every site. `npm run check:budget` measures it after a build, and
`npm run verify` runs that for you:

```bash
gzip -c dist/page-hook.js | wc -c
```

## Architecture

```
src/core/       pure logic: types, classification, URLs, filenames, noise,
                rows, hashing, font facts, torrent pointers. No chrome.*, no DOM.
src/addons/     the path language, the engine, the built-in specs (all data)
src/bus/        the typed message contract; the only place a payload is declared
src/store/      per-tab media store (one key per item), settings
src/platform.ts which browser APIs exist, answered by capability not by name
src/background/ the service worker: ingest, sniffing, jobs, badge, menu, tab reset
src/content/    the DOM sweeper, the page-world hook, the picker
src/offscreen/  stream assembly (Chromium offscreen document, Firefox panel)
src/sandbox/    the woff2 -> TrueType converter, driven by postMessage
src/panel/      the side panel: list, rows, preview sheet, settings, posters, export
```

The rules that hold it together:

- `src/core/` is pure and fully unit tested.
- `src/bus/protocol.ts` is the single source of truth for every cross-context
  payload. A handler returning the wrong shape is a compile error.
- Add-ons are JSON. The engine validates at load; a bad paste is one warning.
- The page hook forwards, it does not decide.

The [specification](spec.md) is the contract; [decisions](decisions.md) records
why.

## Writing a test

Tests live in `tests/` and run in node by default. A suite that needs a DOM
declares it:

```ts
/**
 * @vitest-environment jsdom
 * @vitest-environment-options { "url": "https://example.test/" }
 */
```

`tests/helpers/chrome.ts` is a small stand-in for the extension APIs. A module
that imports `src/platform.ts` resolves the API at import time, so the fake has
to be installed before the module under test is imported -- which is why those
suites use a top-level `await import(...)`.

## Checking a platform add-on against a live site

The full method is in [`skills/kidnap-addon/SKILL.md`](../skills/kidnap-addon/SKILL.md).
The short version:

1. Open the site in a real signed-in browser with the DevTools protocol
   attached.
2. Save the JSON the page actually loads, and the URL it requested, into
   `captures/` (or `captures/index.json` for the harness below). That folder is
   gitignored.
3. Run the built-in rules against it:

   ```bash
   npx vitest run tests/live.test.ts --reporter=verbose
   ```

4. Record the result in [platforms.md](platforms.md).

A fixture proves a rule reads the shape that was captured. Only a live check
notices that the site stopped sending it.

## Commits

Subject in the imperative, under 72 characters. A body only for what the diff
cannot show: a constraint, an invariant, a reason. One logical change per
commit, and each commit passes `npm run verify` on its own.

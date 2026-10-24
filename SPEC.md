# Kidnap — rebuild specification

This document locks down what the rebuilt extension is, which choices were made,
and why. It is the contract the implementation and the verification are measured
against. Decisions that changed later live in `docs/adr/`, not here; this file
states the position as built.

## 1. What it is

A Manifest V3 browser extension that detects the images, video, audio, streams,
documents and fonts a page has already loaded, and lets the user save them.
Chromium is the primary target; Firefox is built from the same source with a
manifest overlay. Everything runs on the user's machine: no server, no account,
no telemetry, no remote code.

The product name stays **Kidnap**. The extension is rebuilt in a new directory
from new code; the source it was rebuilt from is read for behaviour and for the
reasoning behind its decisions, not copied.

## 2. The behavioural contract

Eight statements the finished extension has to satisfy. Each is verified in
§9.
1. **Detection.** A tab's media is found by five independent sources: response
   headers (`webRequest`), a DOM sweep in every frame, a page-world hook over
   `fetch`/`XMLHttpRequest`/`createObjectURL`, declarative add-ons that read
   site JSON APIs (or JSON rendered into the page), and a right-click capture.
   The three automatic detectors funnel through one ingest path, so
   classification, noise filtering and metadata merging happen once.
2. **The list.** The panel lists what the tab found, deduplicated by URL
   (fragment-insensitive), with renditions of one post collapsed into one row
   carrying a quality picker. It filters by kind, sorts four ways, previews in
   a sheet, and offers selection, copy, and a JSON export with query values
   redacted.
3. **Direct files** go to the browser's download manager unchanged, with a
   template-driven filename that is safe on every filesystem.
4. **Segmented streams** (HLS, DASH) are fetched piece by piece and joined into
   one file without re-encoding, in an offscreen document on Chromium and in
   the panel page on Firefox.
5. **Fonts** are a media kind. A web font saves byte-for-byte, or converts to
   TrueType in a sandboxed page (Chromium only; Firefox omits the button).
6. **Add-ons are data.** An add-on is validated JSON naming hosts, path
   prefixes and where inside a response the media lives. It cannot execute
   code, cannot open connections, and cannot touch the page. A user can paste
   one in Settings and it works after a reload.
7. **Protected content.** A page that negotiates EME, or serves a
   DRM-labelled response, has its media marked Protected with the download
   control disabled and the reason shown. Nothing attempts a workaround.
8. **No exfiltration.** The only outbound traffic is media the user chose to
   save, and endpoint reads the user's add-ons name, on the session the page
   already holds. The extension's own requests (thumbnails, posters) are never
   recorded as detections.

## 3. Required behaviours carried from the source's records

These are recorded as fixed regressions in the source repository. A rebuild
that reintroduced any of them would be a worse product, so they are part of the
specification:
- The picker's listeners sit on the capture phase, because a site framework
  that stops bubbling must not silence the picker.
- The DOM sweep is debounced **with a maximum delay**, so a page that never
  stops mutating still gets swept; and the picker reports the media under the
  pointer, so the row exists before the sweep reaches it.
- The panel remembers a storage change that arrives before it knows its tab,
  and backs storage events with a slow poll.
- The page hook asks the background for its watch table, so an add-on the user
  pasted in is watched, not only the built-ins.
- A saved setting takes effect immediately, not on the next storage event.
- A response whose initiator is the extension's own origin is not media.
- The store writes one key per item, batches the index on a 150 ms timer,
  serialises per tab, recovers items whose write failed, and keeps a running
  stream job alive after its tab is cleared.
- A TikTok video address carries no filename, so its rule asserts the mime.

## 4. Stack, and the alternative rejected

| Choice       | Decision                                                                  |
| ------------ | ------------------------------------------------------------------------- |
| Language     | TypeScript, `strict` + `noUncheckedIndexedAccess`, `verbatimModuleSyntax` |
| Bundler      | Vite, one module build + three IIFE builds driven by one Node script      |
| Tests        | Vitest, node environment, jsdom only where a DOM is needed                |
| Lint/format  | Biome                                                                     |
| End-to-end   | Playwright driving a real Chromium with the built extension               |
| Runtime deps | `mediabunny` (stream assembly), `wawoff2` (woff2 binding for the sandbox) |

**WXT (and Plasmo/CRXJS) were considered and rejected.** The build has four
shapes the framework does not model cleanly: a page-world hook that must be one
IIFE with no imports and a hard size budget in CI; a sandboxed converter that
must stay a classic script beside a verbatim-copied asm.js binding; a Firefox
manifest overlay whose `null` values _delete_ keys; and exact output paths the
manifest references (`background/index.js`, `content/index.js`, `page-hook.js`
at the root). WXT is the right default for a conventional extension; here the
escape hatches would outnumber the conventions, and the whole build script is
about a hundred lines that do exactly what the manifest says.

**A UI framework (React, Svelte) was considered and rejected.** The panel is
one keyed list re-rendered from storage events; a hundred-line `el()` helper
and row reconciliation do the same job with no build-time or bundle cost, and
the page hook must ship with no framework code at all.

## 5. Architecture

```
src/core/       pure logic: types, classification, URLs, filenames, noise,
                rows, hashing, font facts. No chrome.*, no DOM.
src/addons/     the path language, the engine, the built-in specs (all data)
src/bus/        the typed message contract; the only place a payload is declared
src/store/      per-tab media store (one key per item), settings
src/platform.ts which browser APIs exist, answered by capability not by name
src/background/ the service worker: ingest, sniffing, jobs, badge, menu, tab reset
src/content/    the DOM sweeper, the page-world hook, the picker
src/offscreen/  stream assembly (Chromium offscreen document, Firefox panel)
src/sandbox/    the woff2 → TrueType converter, driven by postMessage
src/panel/      the side panel: list, rows, preview sheet, settings, poster
                frames, export
```

Layer rules, enforced by review and by the test layout:
- `src/core/` imports nothing from `chrome.*` or the DOM. Everything in it is
  unit tested.
- `src/bus/protocol.ts` is the single source of truth for every cross-context
  payload. A handler that returns the wrong shape is a compile error.
- An add-on is pure JSON. The engine validates at load; a malformed paste is
  one warning, never a broken capture session.
- The page hook does as little as possible: it forwards URLs that look like
  media and bodies that a registered add-on asked for. It is held to an 8 KB
  gzipped budget by CI, because it is injected into every page on every site.

### 5.1 Detection model

- `webRequest.onHeadersReceived` (observing only, `extraHeaders` on) reports
  responses whose content type is interesting or whose path ends in a known
  media extension. Responses labelled with DRM content types are reported as
  protected.
- The content script sweeps the DOM (elements, `srcset`, lazy attributes, CSS
  background images within a budget, social meta tags, download links), diffs
  against what it has already sent, and re-sweeps on a capped debounce.
- The page hook reports fetch/XHR URLs with a known media extension, clones
  and forwards the bodies of endpoints the add-on table names (deduplicated by
  URL + length fingerprint, budgeted), and reports `createObjectURL` calls as
  a rescan signal.
- Add-on bodies are parsed and walked by the path language: `a.b[].c` fans out
  over arrays, `^` climbs to the match's own ancestors, `/x.y` reads absolute
  from the root, `{template}` builds a URL from values, `when` guards a rule,
  `rewrite` upgrades a CDN URL's query. A rule that fails is skipped; a rule
  that cannot work is rejected at load.
- The right-click menu bypasses the noise filter: pointing at something is a
  request, not detection.

### 5.2 Storage model

Media lives in `chrome.storage.session`, one key per item (`m:<tab>:<hash>`),
written once and never rewritten; a per-tab index (`x:<tab>`) is flushed on a
150 ms timer; jobs live under `j:<tab>`. Every mutation goes through the store,
serialised per tab. A tab is capped at 2000 items. Settings live in
`chrome.storage.sync` under one key and are coerced on every read.

### 5.3 Panel model

The panel renders a keyed list: rows are reused and updated in place against a
row signature, posters are generated only for rows in view (two decodes at a
time, LRU-bounded, never persisted), and the preview/settings/rendition
surfaces are one native `<dialog>` sheet with `closedby="any"` where supported.

## 6. Design direction

Carried from the source's `DESIGN.md`, unchanged in substance: a tool panel
used many times a day, structured like Apple HIG (sheets, grouped lists,
system typography) with Material 3 Expressive expression spent only where shape
carries meaning. Dials **ENERGY 1 / RHYTHM 2 / MOTION 1**. Pills on filters,
badges and primary buttons only; one accent on the primary action; the sheet
scrim is the only blurred surface; both themes first class; every text pairing
checked against WCAG AA by a script that reads the tokens.

## 7. Versioning, packaging, distribution

- One version in `package.json`, stamped into both manifests at build time.
- `npm run build` (Chromium) / `build:firefox`; `npm run package` zips both
  into `artifacts/` and removes `dist/`.
- CI runs `npm run verify`, builds Firefox, packages, checks contrast
  separately, and enforces the page-hook budget.
- Release: tag must match the package version, archives are checksummed
  (`SHA256SUMS`) and attested with build provenance, and no archive may
  contain a source map.

## 8. What it deliberately does not do

- No DRM, paywall or authentication bypass.
- No listing of `blob:` or `data:` addresses; a blob triggers a rescan.
- No reading of page globals or of client ids scraped from bundles (Bandcamp,
  SoundCloud stay unsupported rather than shipped fragile).
- No Safari support. No proxying of CORS-blocked posters.
- No live-site automation in CI; the end-to-end harness serves its own page.

## 9. Verification

Every claim above is checked by one of these, all runnable locally:

| Claim area              | How it is verified                                                                                                      |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Core logic (§2.1–2, §3) | Unit tests over `src/core`, `src/addons`, `src/store`, `src/background/ingest`, `src/content/dom`                       |
| Add-on rules (§2.6)     | The engine run against captured responses (`tests/fixtures/*.json`), asserting counts, groups and metadata              |
| Types                   | `tsc --noEmit` with strict settings                                                                                     |
| Style/quality           | `biome check .`                                                                                                         |
| Contrast (§6)           | `scripts/contrast.mjs` over both themes                                                                                 |
| Build (§4, §7)          | `scripts/build.mjs` for both targets, checked for required outputs                                                      |
| Page-hook budget        | CI step: gzipped size ≤ 8 KB                                                                                            |
| The product (§2)        | `scripts/e2e.mjs`: real Chromium, locally served media page, drives the panel and ends with a file in a download folder |

The end-to-end run needs no account and no live site, so its result is
reproducible. Driving real signed-in sites is a manual step documented in the
method, not part of the automated gate.

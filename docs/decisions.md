# Decisions

One record per decision that shaped the product, in the order they matter. A
decision that changed later is amended here rather than left to be
rediscovered. Each entry says what was decided and what it costs.

## 0001 A blob is a signal, not an item

`blob:` URLs point into the player's memory. A row for one cannot be saved by
anything, so seeing one triggers a DOM rescan instead. The manifest or segment
behind it is what the user actually wants.

Consequence: where the real source cannot be resolved, the media does not
appear at all. A MediaRecorder capture path was left out rather than shipped
half-wired.

## 0002 No DRM bypass

Encrypted delivery is marked Protected, with the download control disabled and
the reason shown. No key requests, no license-server calls, no workarounds.

Consequence: some media cannot be saved. That is the position, not a gap.

## 0003 Add-ons are data, never code

An add-on is validated JSON naming hosts, paths and fields. It cannot execute,
open connections, or touch the page.

Consequence: some sites cannot be supported this way (a page global, a scraped
client id). They are documented as missing rather than shipped fragile.

## 0004 One storage key per item

Media lives in `storage.session` as one key per item plus a per-tab index,
written once. Rewriting one array per detection is quadratic in bytes for a
linear amount of work, and races between detectors drop items.

Consequence: reads are two round trips, and every mutation must go through
`src/store/tab.ts`. A read-modify-write anywhere else is a bug.

## 0005 mediabunny for stream assembly

Hand-rolling an HLS/DASH parser and an MP4 muxer is worse than one dependency
that does it. It handles `EXT-X-MAP`, `EXT-X-BYTERANGE` and rotating keys, and
its conversion is a packet copy.

Consequence: one large runtime dependency, loaded only in the assembler.

## 0006 Fonts and pages as sources

Fonts are media, and a site that renders its data into the page (Adobe Fonts,
and now Behance and Instagram) is read as a document rather than an API.

Consequence: the embedded mechanism must be conservative: the content script
tests markers locally before sending a page, and the engine reads every marker
occurrence because one page carries several payloads.

## 0007 The sheet is a native dialog

Preview, settings and the quality picker live in one `<dialog>` opened with
`showModal()`. The focus trap, Escape, the top layer and focus restoration come
from the browser.

Consequence: `closedby="any"` needs a fallback click handler for older
browsers, which `src/panel/sheet.ts` has.

## 0008 The extension's own requests are not media

The panel's thumbnails are fetched by the browser like any image and attributed
to the tab the panel points at. Taking them at face value wrote a second copy
of a tab's media into it.

Consequence: the sniffer checks the initiator, the document URL and the origin
URL against the extension's own origin.

## 0009 The page hook is delivered by the manifest on Chromium

A `MAIN`-world content script at `document_start` runs before the page's first
script, so there is no race to lose. Firefox does not implement the field
reliably, so there the hook is injected as a script tag and retried until it
answers.

Consequence: the content bundle carries the built-in watch table as well, so
the hook has something to watch before the first round trip.

## 0010 A stream job whose assembler is gone is failed

A service worker restart or a closed panel leaves a job marked running with
nothing to report it. The assembler announces every boot, and jobs older than a
short window are failed rather than left hanging.

Consequence: a job younger than the window may briefly survive a dead
assembler, which is the cost of not failing the job the new assembler is about
to pick up.

## 0011 Torrents are pointers, not downloads

`.torrent` files and magnets are detected, previewed and saved. The swarm is
never joined: no tracker, no DHT, no peer, no piece.

Consequence: Kidnap has no BitTorrent client, by position. Preview reads
metadata only. A magnet's `tr` passkey is visible in the row and redacted in
the export.

## 0012 The path language carries ancestry

Each match carries only its own ancestor chain. A caption can only come from
the post that actually contains the media, not from a neighbour.

Consequence: `at` paths and media paths share one grammar: fan-out `[]`,
indices `[0]`, carets `^`, and absolute `/a.b`.

## 0013 A bare `[]` fans out over the root

Imgur's homepage response is a bare array. Requiring an object field to fan
out would make the most common shape unreadable. `[]` on its own now iterates
the cursor when it is an array.

## 0014 `at` paths may index arrays

The Relay envelope Instagram renders its data into has array positions
(`require[0][3][0]`). `read` already supported indices; `pluck` did not, which
made the grammar differ between `at` and media fields for no reason. Indices do
not add a level to the ancestor chain, matching `read`.

## 0015 Keep the old shape beside the new one

A response captured today is not the response a saved fixture holds, and a
fixture is the only regression evidence for a shape a site no longer serves. X
ships three rule sets, TikTok two, and each is covered by a capture. The cost
is data, not code.

## 0016 Hand-rolled Vite build

Four entry shapes (module worker and pages, IIFE content script, IIFE page
hook, IIFE sandbox converter) plus a Firefox manifest overlay do not fit a
framework cleanly. WXT was considered and rejected for this project; the whole
build script is about a hundred lines that do exactly what the manifest says.

## 0017 Verify against the live site, record it, never commit it

Fixtures cannot notice that a site stopped sending a shape. A manual CDP check
with a signed-in browser is the only honest way, and its captures stay out of
the repository. `docs/platforms.md` carries the date and the result.

Consequence: the check is manual and can go stale; the record says when it was
last done.

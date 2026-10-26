# Changelog

## 1.2.2

### Fixed

**The export redacts every url it carries, however deeply it is nested.** The
redaction pass looked only at the top-level url fields of an item. The
renditions of one post hang off the item as variants, and every variant's url
kept its full query string: live CDN signature tokens, user ids and routing
parameters riding along in the most likely thing in this extension to be
pasted somewhere public. The pass now walks the whole export and redacts the
query of every string that parses as a url with one, whatever the key and
whatever the depth. Prose and queryless paths are untouched, and a magnet's
query — passkey included — was already redacted at the top level and still is.

## 1.2.1

### Fixed

**The list holds its scroll.** Every render detached the scrolling list from
the document and emptied it, which threw the scroll position away and forced
every row to be rebuilt from scratch — the keyed row-reuse the panel was
built around never actually ran. Renders arrive on a two-second poll and on
every detection burst, so the list snapped back to the top within seconds of
any scroll. The rows are reconciled in place now, and only the chrome above
and below the list is swapped: the reuse machinery works as designed, and a
video poster is no longer re-attached on every render. Found by hand on a
long list; the end-to-end run now scrolls the list across three renders and
checks that it stays.

## 1.2.0

### Added

**Torrent pointers are a media kind.** `.torrent` files and magnet links were
invisible: the extension had no entry for either, so a page offering a torrent
showed nothing. Both are detected now — a `.torrent` by its extension and by
the `application/x-bittorrent` content type the server sends, a magnet from
the page's own links — and both are listed, saved and copied. A `.torrent`
saves byte-for-byte through the download manager; a magnet is the pointer
itself, so saving hands it to whatever the operating system opens it with.

The preview parses the pointer and shows what is actually in it: the name,
the info hash, the size, the file list and the trackers. A magnet needs no
fetch at all — the URI is the data — and a `.torrent` is read once, when the
sheet opens. The boundary is recorded in
[ADR 0011](docs/adr/0011-torrents-are-pointers-not-downloads.md): the pointer
is read and shown, and the swarm it names is never joined. There is no
BitTorrent client here, on purpose — joining one would break the promise that
nothing leaves the machine except requests to pages the user is on, the
platform has no socket API for it, and the store position that refuses DRM
would not survive the combination.

Verified by new unit tests over the bencode reader (including the info-hash
span, pinned against a fixture captured from a live release) and by the
end-to-end run, which now serves a real `.torrent` and a magnet and checks
that both are listed and that both preview their metadata.

## 1.1.0

### Fixed

**On Chromium the page hook is delivered by the manifest.** The hook used to
reach the page as a script tag the content script created, and its code had to
load over the network, so a request the page made in the very first moments of
its life could beat it. The manifest now declares the hook as a MAIN-world
content script at document_start: the browser puts it in the page before the
page's first script runs, with no resource to load and no injection to race.
The hook is no longer a web-accessible resource, so a page can no longer see
it as a fetchable URL either. Firefox keeps the script-tag delivery, where the
manifest field is not implemented. The reasoning is in
[ADR 0009](docs/adr/0009-the-hook-is-delivered-by-the-manifest.md).

**Jobs owned by an assembler that died are failed, not left running.** Closing
the panel during assembly on Firefox, or restarting the browser during one on
Chromium, used to leave a row that said Downloading forever. The assembler
host announces every boot; on the announcement, the background fails every
stream job still queued or fetching that no live assembler can be working on,
and a cleared tab keeps a live stream job only where an assembler can outlive
it. A direct download queued when the worker died starts again on the next
worker start. The reasoning is in
[ADR 0010](docs/adr/0010-jobs-of-a-dead-assembler-are-failed.md).

**One spelling of the settings key.** The content script read the settings
under a second copy of the key the store owns. The store's constant is shared
now, so a rename cannot silently break the reader that did not follow.

## 1.0.0

The first release of Kidnap. It detects, previews and saves the
media a page has already loaded, and everything it does happens on the machine
it is installed on.

### Detection

Five sources feed one list. The network observer reads response headers and
recognises media by the content type the server sent and by file extension,
carrying the size and metadata the server reported. A document sweep runs in
every frame and reads elements, `srcset` candidates, lazy-loaded attributes,
CSS background images, social meta tags and download links. A page-world hook
watches `fetch`, `XMLHttpRequest` and `URL.createObjectURL`, forwarding media
URLs and the JSON bodies of endpoints an add-on has asked about. Declarative
add-ons map site-specific JSON APIs, and JSON rendered into a page where no API
may be called. A right-click entry captures whatever the pointer is on,
unfiltered.

The three automatic detectors funnel through one ingest path, so classification,
the noise filter and the metadata merge happen once, in one order. The
extension's own requests are never recorded as detections, so the panel's
thumbnails do not write a second copy of a tab's media into that tab.

### The list

Renditions of one post collapse into a single row with a quality picker, ranked
by pixels, then bitrate, then size. Rows filter by kind and sort four ways. A
preview opens in a native dialog sheet, with the media largest and the metadata
underneath. Selection, copy, and a JSON export with query values redacted are
on the toolbar. Posters for video rows are decoded from the file itself, only
for rows on screen, two at a time, held in memory and never written to disk.

### Saving

A direct file goes to the browser's download manager under a template-driven
filename that is safe on every filesystem. A segmented stream is fetched piece
by piece and joined into one file without re-encoding, on Chromium in an
offscreen document so it outlives the panel, and on Firefox in the panel page. A
web font saves byte for byte, or converts to TrueType in a sandboxed page on
Chromium.

### Add-ons

Nine built-in add-ons cover X, Instagram, TikTok, Imgur, Behance, Pinterest,
Bluesky and Adobe Fonts, every rule written against a captured response and
covered by a fixture cut from the same capture. Users can paste their own as
JSON in Settings; an add-on cannot execute code, and one with the same id as a
built-in replaces it.

### Verified

182 unit tests, a contrast check over both themes, a build for Chromium and for
Firefox, a page-hook bundle held under its 8 KB gzipped budget, and an
end-to-end run of the built extension in a real Chromium against a locally
served page, ending with a file in the download folder and an add-on reading a
JSON endpoint.

# Changelog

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

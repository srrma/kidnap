# Troubleshooting

## The panel says "Nothing found yet"

- **The tab was open before the extension was installed or reloaded.** Reload
  the page. Detection starts when the page loads, not when the panel opens.
- **The host is muted.** Check **Stop detecting on** in Settings.
- **The page's media arrived while the service worker was asleep.** A response
  event that arrives while the worker is starting can be missed. Reload the
  page; it is a Manifest V3 property, not something a setting can fix.
- **The page plays a `blob:`/MediaSource stream.** A blob is a pointer into the
  player's memory, not a file, so it is not listed. The manifest or segment
  behind it is what Kidnap looks for. Where the player never exposes one (some
  sites deliver everything through MSE), nothing appears. YouTube is one.

## A video plays but is not in the list

The player may be fetching ranged segments (`Range: bytes=...`). A range
request is never a whole file, so it is dropped at every noise level. This is
deliberate: listing every segment as a separate item would bury the list.

If the player also requests a manifest (`.m3u8`, `.mpd`), that is listed as a
stream and can be assembled.

## The PDF I opened was missed the first time

Same worker-startup race as above; a reload finds it. It was observed live once
and is recorded in [Platforms](platforms.md).

## Everything is marked Protected

The page negotiated encrypted media (EME), or a response carried a DRM content
type. Kidnap marks the whole tab and disables saving, because the bytes cannot
be reconstructed. There is no workaround, by design.

## A row will not load or save

Links from CDNs carry time-limited signatures. Reload the page to capture fresh
URLs, then try again. A preview that fails with a 403 will fail to save the same
way.

## A stream assembly fails

- The link expired: reload the page and queue it again.
- The error says the stream is encrypted: it cannot be saved, and Kidnap does
  not try.
- The manifest is unusual: DASH parsing is deliberately shallow, so multi-period
  manifests with segment timelines may not resolve.
- There is no resume. A stopped job starts over.

On Firefox the assembly runs in the panel, so keep the panel open until it
finishes.

## The TTF button is missing

Font conversion needs the sandboxed converter, which only exists in the
Chromium build. Firefox does not implement the manifest sandbox the way
Chromium does, so the button is not offered there rather than offered and
broken. **Save** still gives you the original font file.

## The font preview fails

The preview fetches the font with the page's session. A 403 means the font URL
expired or the server refuses it. Saving may still work if the URL is fresh.

## Video rows show a VIDEO badge instead of a picture

A poster frame has to be readable back from the canvas, which needs the CDN to
send permissive CORS headers. Most do not, and nothing proxies them. When an
add-on already knows a real poster image, that is used instead; when the poster
field holds the video itself, a frame is decoded instead. Protected media never
gets a poster.

## A pasted add-on finds nothing

- Reload the page after saving it. The page hook is told the new watch table a
  moment after the page starts, and a request made before that is missed.
- Check the add-on's `hosts` and `apiPaths` against what the page actually
  requests. An add-on claims a request by host and path before it reads the
  body.
- A structurally valid add-on that matches nothing is accepted and stays quiet
  by design. [Add-ons](add-ons.md) explains the paths.
- If you are writing one, read `skills/kidnap-addon/SKILL.md`. Never write a path
  you have not seen in a real response.

## The panel shows a different tab than I expect

The panel follows the active tab. If it was opened as its own tab, it uses
`?tabId=` when present and otherwise the last active http(s) tab, skipping
extension pages. Switching tabs re-reads the list.

## The export contains REDACTED everywhere

That is the point: every URL's query values are replaced with `REDACTED` before
the export leaves the extension, because an export is the most likely thing to
be pasted in public. The parameter names are kept.

## Nothing is downloading

Check the queue at the bottom of the panel for a failed job and its reason. A
`downloads` API failure is usually a filename the filesystem refused (the
template is sanitised, but a folder setting can still be wrong) or a URL that
expired.

# Chrome Web Store listing

The metadata and disclosures for a Chrome Web Store submission, kept beside the
code so they can be checked against it rather than remembered.

## Name and description

**Name:** Kidnap

**Short description (132 characters max):**

> Find the images, video, audio, streams and documents a page has loaded, and save them. Everything stays on your machine.

**Category:** Productivity Tools

**Tags:** media, download, images, video, audio, developer tools

## Permissions justifications

Each permission is asked for one reason, and the reason is the whole of what
the extension does with it.

| Permission     | Justification for the review team                                                                                                                                                                                                                                                                                                                                          |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `webRequest`   | The extension lists the media a page has already loaded. It reads the response headers of requests the page makes, so a file can be recognized by the content type the server sent rather than by its name. It never blocks, rewrites or returns a value for a request, and it ignores the requests the extension makes itself. No response body is read through this API. |
| `storage`      | Keeps the media found for the current tab, so the panel can show it, and keeps the settings and the user's own add-ons. The settings live in the sync area so they follow a signed-in profile. Nothing is sent anywhere.                                                                                                                                                   |
| `downloads`    | Saves the file the user chose. The extension asks the browser's download manager to fetch a media URL and put it in the user's downloads folder.                                                                                                                                                                                                                           |
| `contextMenus` | Adds one entry to the right-click menu, "Kidnap this media", which adds the media under the pointer to the list.                                                                                                                                                                                                                                                           |
| `sidePanel`    | Opens the panel in the browser's side panel, where the list of found media is shown. The panel is the extension's only interface.                                                                                                                                                                                                                                          |
| `offscreen`    | Chromium only. It lets a long stream assembly keep running when the panel is closed, which is the normal case for a video that takes minutes to download.                                                                                                                                                                                                                  |
| `<all_urls>`   | The extension works on any site, so it has to be able to read the pages the user is on. The user can mute individual hosts in the settings, which switches detection off there.                                                                                                                                                                                            |

## Privacy disclosures

- **No data collection.** The extension collects nothing.
- **No data is sold, shared or transferred to third parties**.
- **No user content is transmitted anywhere**. The only requests the extension
  makes are to the media URLs the user chooses to save, and to the endpoints a
  site-specific add-on names.
- Those requests go to the site the user is already on.
- **No remote code.** Everything the extension runs is inside the package. The
  Manifest V3 platform forbids fetching code at runtime, and the extension does
  not try.
- **No encryption, no authentication, no account.** The extension has no server
  to talk to.

A privacy policy is required by the store. It can be the README and
[SECURITY.md](SECURITY.md) read as one document, published at whatever URL the
repository is served from.

## Screenshots

1280 by 800 or larger, showing the panel with real media in it. The
`npm run e2e` run writes pictures of the panel into `artifacts/`, which are the
real thing rather than a mock-up.

## Review notes

Worth writing in the submission, because a reviewer will look for them:
- The extension does not bypass DRM, paywalls or authentication. A page that
  negotiates encrypted delivery has its media marked **Protected** and the
  download control disabled with the reason shown. This is enforced in the
  code, not merely documented.
- The extension reads no response bodies through `webRequest`. The only bodies
  it reads are the JSON responses of endpoints a site-specific add-on names,
  and those are read in the page's own context and forwarded.
- A user add-on is JSON. It cannot execute code, cannot make a request of its
  own, and cannot reach the page.
- The font converter runs in a sandboxed page with an opaque origin and no
  extension permissions. It is handed bytes and gives bytes back.

## Version history

| Version | Date       | Summary                                                                                                                                                                                                                                                                   |
| ------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1.2.2   | 2026-10-25 | The JSON export redacts the query of every url it carries at any depth, not only the top-level fields; variant urls no longer leak signature tokens, user ids or routing parameters.                                                                                       |
| 1.2.1   | 2026-10-25 | The media list holds its scroll position across renders instead of snapping back to the top; rows are reconciled in place, so posters are no longer rebuilt on every render.                                                                                              |
| 1.2.0   | 2026-10-25 | Torrent pointers are detected, listed and previewed: `.torrent` files save through the download manager and magnets are handed to the operating system, with the metadata (name, info hash, size, files, trackers) parsed for the preview. The swarm is never joined.     |
| 1.1.0   | 2026-10-24 | The page hook is delivered by the manifest on Chromium instead of an injected script tag; stream and download jobs owned by an assembler that died are failed with a reason instead of hanging; the settings key lives in one place.                                      |
| 1.0.0   | 2026-10-24 | First release of the rebuilt extension: detection from five sources, a side panel that lists and previews what was found, direct downloads, stream assembly, web font saving with TrueType conversion, JSON export, and declarative add-ons covered by captured fixtures. |

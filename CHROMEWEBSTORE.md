# Chrome Web Store Listing — Kidnap

> Last Updated: 2026-12-07

## Store Listing

**Extension Name**

Kidnap

**Short Description**

Find and save the images, video, audio, streams, documents and fonts a page has already loaded.

**Detailed Description**

Kidnap collects the media a page has already loaded and lets you save it. It works on any site, and everything stays on your machine: no account, no server, no telemetry.

What it finds
Images, video, audio, segmented streams (HLS and DASH), documents and web fonts. Five independent detectors feed one list: the network responses your browser receives, the page's own elements, the requests the page's player makes, site-specific add-ons, and anything you right-click.

The list
Everything found for the tab appears in one panel, deduplicated, with quality variants of the same post collapsed into one row and a picker for the rendition you want. Filter by type, sort, preview before saving, copy URLs, or export the list as JSON with sensitive query values redacted.

Saving
Direct files go to your browser's normal download manager with a filename you can configure. Segmented streams are fetched piece by piece and joined into one file without re-encoding, so the saved copy is the bytes that were streamed.

Fonts
A web font can be saved exactly as the server sent it, or converted to TrueType, which is what Windows will install.

What it will not do
No DRM, paywall or login bypass. Content a site encrypts for delivery is marked Protected and cannot be downloaded. Torrent files and magnet links are detected, previewed and saved as pointers; Kidnap never joins a swarm.

Privacy
Nothing leaves your machine except requests to the media you chose to save, made on the session the page already holds.

**Category**

Photos

**Single Purpose**

Detect the media a web page has already loaded and let the user save it.

**Primary Language**

English

## Graphics & Assets

| Asset                 | Dimensions          | Status           | Filename                      |
| --------------------- | ------------------- | ---------------- | ----------------------------- |
| Store Icon [REQUIRED] | 128×128 PNG         | ✅ Ready         | `icons/128.png`               |
| Screenshot 1          | 1280×800 or 640×400 | 🟡 Needs capture | `docs/images/panel.png`       |
| Screenshot 2          | 1280×800 or 640×400 | 🟡 Needs capture | `docs/images/panel-dark.png`  |
| Screenshot 3          | 1280×800 or 640×400 | 🟡 Needs capture | `docs/images/panel-sheet.png` |
| Small Promo Tile      | 440×280             | ⬜ Not created   |                               |

### Screenshot Notes

The e2e run writes real panel screenshots into `artifacts/`. The store needs
1280×800 (or 640×400) frames, so they have to be re-shot at that size with a
loaded list on a representative page: the light list, the dark list, and one
preview sheet open.

## Permissions Justification

| Permission   | Type             | Justification                                                                                                                                |
| ------------ | ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| webRequest   | permissions      | Reads response headers to recognise media by the content type the server sent. It only observes: nothing is blocked, redirected or modified. |
| storage      | permissions      | Keeps the media found for each tab, your settings, and your add-ons.                                                                         |
| downloads    | permissions      | Saves the files you pick, and the assembled stream files.                                                                                    |
| contextMenus | permissions      | Adds the right-click "Kidnap this media" entry.                                                                                              |
| sidePanel    | permissions      | Shows the list beside the page you are browsing. Firefox builds use its sidebar instead.                                                     |
| offscreen    | permissions      | Keeps a long stream assembly running after you close the panel.                                                                              |
| `<all_urls>` | host_permissions | Media can be on any site, and detection is the product. You can mute individual hosts in Settings, which switches detection off there.       |

## Privacy & Data Use

### Data Collection

**Does the extension collect user data?** No.

Everything detected stays in the browser's own per-tab session storage. Nothing
is transmitted to the developer or any third party. Media URLs are requested
only when the user asks to save or preview them, from the server the page
already used.

| Data Type                    | Collected? | Transmitted Off-Device? | Purpose | Shared with Third Parties? |
| ---------------------------- | ---------- | ----------------------- | ------- | -------------------------- |
| Personally identifiable info | No         | No                      |         | No                         |
| Health info                  | No         | No                      |         | No                         |
| Financial info               | No         | No                      |         | No                         |
| Authentication info          | No         | No                      |         | No                         |
| Personal communications      | No         | No                      |         | No                         |
| Location                     | No         | No                      |         | No                         |
| Web history                  | No         | No                      |         | No                         |
| User activity                | No         | No                      |         | No                         |
| Website content              | No         | No                      |         | No                         |

### Data Use Certification

- [x] Data is NOT sold to third parties
- [x] Data is NOT used for purposes unrelated to the extension's core functionality
- [x] Data is NOT used for creditworthiness or lending purposes

## Privacy Policy

**Privacy Policy URL**

Needed before submission. A one-page policy is enough: Kidnap collects
nothing, stores detections only in the browser session, sends nothing to the
developer, and makes network requests only to the media the user asks to save.

## Distribution

**Visibility**: Public

**Regions**: All regions

## Developer Info

**Publisher Name**

Needs the publishing account's name.

**Contact Email**

Needs a public contact address.

**Support URL / Email**

A GitHub Issues page for the repository is the natural choice.

**Homepage URL**

The repository page.

## Version History

| Version | Date       | Changes                                                                          | Status |
| ------- | ---------- | -------------------------------------------------------------------------------- | ------ |
| 2.0.0   | 2026-12-07 | Rebuilt from the ground up. Same product, new code, verified against live sites. | Draft  |

## Review Notes

### Known Issues / Limitations

- `webRequest` is a broad permission, and it is why the extension is Chromium
  first. The justification above explains that it only observes.
- `<all_urls>` is unavoidable for a detector that works wherever media is.
  Settings can mute hosts.
- The font converter uses a sandboxed page, which the store review may ask
  about. It is declared under `sandbox.pages` in the manifest and runs on an
  opaque origin with no extension APIs.

### Rejection History

None yet.

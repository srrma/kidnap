# Installation

Kidnap runs in Chromium browsers and in Firefox. There is no server and no
account: the extension is the whole product.

## From a release

Releases are published as archives for both browsers, each with a checksum and
an attestation beside it.

1. Download `kidnap-<version>-chromium.zip` or `kidnap-<version>-firefox.zip`
   from the releases page.
2. Check it before loading it:

   ```bash
   shasum -a 256 -c SHA256SUMS
   gh attestation verify kidnap-<version>-chromium.zip --repo srrma/kidnap
   ```

   The attestation names the commit and the workflow run that built the
   archive, so verifying it needs no trust in the person who published it.

3. Unzip it somewhere you will keep it.

## From source

Requirements: Node 22 or newer.

```bash
git clone <the repository>
cd kidnap
npm install
npm run build
```

The build writes to `dist/`.

## Load it

**Chromium (Chrome, Edge, Brave, Arc...).** Open `chrome://extensions`, turn on
Developer mode, choose **Load unpacked**, and select the `dist/` directory (or
the unzipped release).

**Firefox.** Open `about:debugging#/runtime/this-firefox`, choose **Load
Temporary Add-on**, and pick `dist/manifest.json`.

A temporary add-on is removed when Firefox closes. To keep one past a restart
without a store, sign it yourself: Firefox Developer Edition and Nightly accept
an add-on signed with a certificate you generated, and release Firefox does
not. Either way the browser warns you that the extension is unsigned, which is
accurate.

## Permissions

The extension asks for:

| Permission     | Why                                                                                                          |
| -------------- | ------------------------------------------------------------------------------------------------------------ |
| `webRequest`   | Reads response headers to recognise media by content type. It only observes; nothing is blocked or modified. |
| `storage`      | Keeps the media found for the tab, the settings and your add-ons.                                            |
| `downloads`    | Saves the files you pick.                                                                                    |
| `contextMenus` | The right-click entry.                                                                                       |
| `sidePanel`    | Chromium only: shows the panel beside the page. Firefox uses its sidebar instead.                            |
| `offscreen`    | Chromium only: keeps a long stream assembly running after the panel closes.                                  |
| `<all_urls>`   | Detection has to work wherever media is. You can mute hosts in Settings.                                     |

## After a rebuild

Reload the extension in the browser. Console output lands in three places: the
service worker console, the content script console for the frame you are
inspecting, and the page console for the page hook.

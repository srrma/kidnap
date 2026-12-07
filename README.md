<div align="center">
  <img src="docs/images/icon.png" width="96" alt="Kidnap icon" />
  <h1>Kidnap</h1>
  <p>Find and save the media a page has already loaded.</p>
</div>

<p align="center">
  <img alt="License" src="https://img.shields.io/badge/license-GPL--3.0--or--later-blue" />
  <img alt="Version" src="https://img.shields.io/badge/version-2.0.0-informational" />
  <img alt="Chromium" src="https://img.shields.io/badge/Chromium-supported-success" />
  <img alt="Firefox" src="https://img.shields.io/badge/Firefox-supported-success" />
  <img alt="Manifest V3" src="https://img.shields.io/badge/Manifest-V3-purple" />
</p>

<img src="docs/images/panel.png" width="360" alt="The Kidnap panel listing detected media" />

Kidnap is a browser extension for Chromium and Firefox. It collects the
images, video, audio, streams, documents, fonts and torrent pointers a page has
already loaded and puts them in one list you can filter, preview and save.

Everything runs on your machine. There is no server, no account and no
telemetry.

## Features

- **Five detection sources.** Network responses, the page's DOM, the page's own
  fetch/XHR calls, site-specific add-ons, and right-click. One list, merged.
- **Quality picker.** Several renditions of one post collapse into one row.
- **Streams, assembled.** HLS and DASH are fetched piece by piece and joined
  without re-encoding, in the background on Chromium.
- **Fonts.** Save the web font byte for byte, or convert it to TrueType on
  Chromium.
- **Torrent pointers.** `.torrent` files and magnets are previewed and saved;
  the swarm is never joined.
- **Protected content stays protected.** Encrypted delivery is marked and the
  save button is disabled with the reason.
- **Data-only add-ons.** A site add-on is JSON. It cannot run code, open
  connections or touch the page.
- **Private by construction.** No analytics, no remote code, no server. See
  [Privacy](docs/privacy.md).

## How it finds things

| Source      | What it catches                                                                                                    |
| ----------- | ------------------------------------------------------------------------------------------------------------------ |
| Network     | Every media response the browser receives, by content type and extension.                                          |
| Document    | `<img>`, `<video>`, `<audio>`, `srcset`, CSS backgrounds, meta tags, lazy attributes, download links. Every frame. |
| Page hook   | Manifests and segments as the page fetches them, plus endpoint bodies an add-on asked for.                         |
| Add-ons     | Site APIs, and sites that render their data into the page, mapped by data.                                         |
| Right-click | Whatever you point at, unfiltered.                                                                                 |

`blob:` URLs are a signal, not an item: they point into the player's memory, so
seeing one triggers a rescan for the real source.

## Install

Requirements: Node 22+.

```bash
npm install
npm run build
```

Then load `dist/` as an unpacked extension in Chromium (`chrome://extensions`,
Developer mode, **Load unpacked**), or `dist/manifest.json` as a temporary
add-on in Firefox (`about:debugging#/runtime/this-firefox`).

The full guide, including permissions and the Firefox notes, is in
[Installation](docs/installation.md).

## Documentation

- [Installation](docs/installation.md)
- [Using Kidnap](docs/usage.md)
- [Add-ons](docs/add-ons.md)
- [Troubleshooting](docs/troubleshooting.md)
- [Privacy](docs/privacy.md)
- [Limitations](docs/limitations.md)
- [Development](docs/development.md)
- [The specification](docs/spec.md)
- [Decisions](docs/decisions.md)
- [Platforms and their last live check](docs/platforms.md)

## Screenshots

| Light                                                             | Dark                                                                  | Preview sheet                                                             | Settings                                                                      | Narrow                                                                    |
| ----------------------------------------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| <img src="docs/images/panel.png" width="180" alt="Light theme" /> | <img src="docs/images/panel-dark.png" width="180" alt="Dark theme" /> | <img src="docs/images/panel-sheet.png" width="180" alt="Preview sheet" /> | <img src="docs/images/panel-settings.png" width="180" alt="Settings sheet" /> | <img src="docs/images/panel-narrow.png" width="140" alt="Narrow panel" /> |

## What it will not do

No DRM, paywall or authentication bypass. No joining torrent swarms. No Safari.
No reading of page globals or scraping client ids out of bundles. The full list
is in [Limitations](docs/limitations.md).

## Help and discussion

- Bugs and feature requests: [Issues](https://github.com/srrma/kidnap/issues).
- Questions and general discussion:
  [Discussions](https://github.com/srrma/kidnap/discussions).
- Before reporting a platform that shows nothing, check
  [Troubleshooting](docs/troubleshooting.md) and
  [Platforms](docs/platforms.md) -- a site changing its API is a known
  failure mode, and a captured response is what fixes it.

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md). In short: `src/core/` stays pure, the
message contract is the only place a payload shape is declared, add-ons are
data, and every change runs `npm run verify`.

## License

GPL-3.0-or-later. See [LICENSE](LICENSE).

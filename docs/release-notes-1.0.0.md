# Release notes 1.0.0

The rebuilt Kidnap. It detects the images, video, audio, streams, documents and
fonts a page has already loaded, previews them, and saves them. Everything runs
on your machine.
- Detection from five sources: response headers, a document sweep, a page-world
  hook, declarative add-ons, and the right-click menu.
- One list per tab: deduped, renditions of one post collapsed into a quality
  picker, filterable by kind and sortable four ways.
- Previews in a native dialog sheet; video rows show a real frame decoded from
  the file itself.
- Direct files to the download manager; segmented streams assembled into one
  file without re-encoding; web fonts saved byte for byte or converted to
  TrueType on Chromium.
- Nine built-in add-ons, every rule covered by a captured fixture, and your own
  add-ons as pasted JSON in Settings.
- Encrypted delivery is marked Protected and not downloadable, as a position
  rather than a gap.

Verified by 182 unit tests, a WCAG AA contrast check over both themes, builds
for Chromium and Firefox, and an end-to-end run of the built extension in a real
browser that ends with a file in the download folder.

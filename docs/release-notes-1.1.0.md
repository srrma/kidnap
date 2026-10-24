# Release notes 1.1.0

Fixed, with no new permissions and no change in data flow:
- On Chromium, the page hook is delivered by the manifest as a MAIN-world
  content script instead of an injected script tag. The first requests of a
  page can no longer beat it, and the hook is no longer a web-accessible
  resource. Firefox keeps the script-tag delivery.
- Stream and download jobs owned by an assembler that died (a closed panel on
  Firefox, a browser restart) are failed with a reason instead of hanging as
  Downloading forever, and a direct download queued when the worker died
  starts again on the next worker start.
- The settings key lives in one place shared by every reader.

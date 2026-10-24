# The hook is delivered by the manifest

## Status

Accepted

## Context

The page hook runs in the page's own JavaScript world, which is the only place
`fetch`, `XMLHttpRequest` and `URL.createObjectURL` can be observed. Until now
it reached that world as a script tag the content script created, pointing at
a web-accessible resource. That delivery had three costs:
- The hook's code had to load over the network, and a request the page made in
  the first moments of its life could beat it. The race was real: instrumented
  runs showed the patch landing between 88 and 399 ms of page time, against a
  page fetch scheduled at 400 ms. The end-to-end harness had to move its
  fixture fetch to 1200 ms to stop losing it.
- `page-hook.js` had to be web-accessible, which made the hook visible to the
  page as a fetchable URL before it did anything.
- The content script carried an injection-and-retry loop whose only failure
  mode was the hook silently never existing.

## Decision

On Chromium, the manifest declares page-hook.js itself as a MAIN-world content
script at `document_start`. The browser puts it in the page before the page's
first script runs, with no resource load and no injection. The
`web_accessible_resources` entry is gone from the Chromium build. The content
script hands the watch table over unconditionally as well as on the hook's
announcement, because the hook can now have run before the content script
attached its listener, and the hook announces itself only once.

Firefox keeps the script-tag delivery. Its support for the manifest's `world`
field on static content scripts is incomplete, and an isolated-world hook
would patch the wrong `fetch` and die quietly.

## Consequence

The first-moments limitation now belongs to Firefox and to the service worker
alone. Chromium's chain no longer has a timing component, and the page no
longer sees a fetchable hook URL. The `world` field needs Chrome 111; this
build's minimum is 116, so nothing is newly excluded.

Sources on the Firefox gap: the
[MDN `content_scripts` reference](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/manifest.json/content_scripts)
and [Bug 1267027](https://bugzilla.mozilla.org/show_bug.cgi?id=1267027).

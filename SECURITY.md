# Security

## Reporting

Report a vulnerability privately: open a security advisory on the repository,
or mail the maintainer. Do not open a public issue for something exploitable
before it is fixed.

## What the extension can reach

Kidnap runs with `<all_urls>` host permissions, so the honest question is what
it does with that reach. The list is short and the code enforces it:

- It **reads** response headers for every request the browser makes, to
  recognise media by content type. It never blocks, redirects or modifies a
  request.
- It **reads** the document of every page, to find media elements.
- It **injects** a hook into the page's own JavaScript world, which observes
  `fetch`, `XMLHttpRequest` and `URL.createObjectURL`. It forwards URLs and, for
  endpoints an add-on named, response bodies to the extension. It never
  modifies a page's data.
- It **stores** detections in `storage.session`, which the browser clears when
  it closes, and settings in `storage.sync`.
- It **fetches** a URL only when the user saves or previews it.

There is no remote code, no analytics and no server. The only outbound traffic
is to media URLs the page already requested and the user asked to keep.

## Add-ons are data

A user add-on is JSON and is validated before it is used. It cannot execute
code, open connections, or touch the page. The worst a malicious add-on can do
is claim a host and produce rows. It can name an endpoint to read, but the body
is read on the session the page already holds, and the result only becomes
rows in the user's own panel.

## The sandbox

Font conversion runs in a page listed under `sandbox.pages`. It has an opaque
origin and no extension APIs; it receives bytes over `postMessage` and returns
bytes. It never sees a URL or a storage key.

## Exports

The JSON export is meant to be pasted into a public issue, so it redacts the
value of every query parameter at any depth, keeping the names. A URL with a
signature in its path is not covered -- paths are not redacted, because a path
is usually the identity of the file. Treat an export as sensitive anyway.

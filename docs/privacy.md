# Privacy

Kidnap has no server, no account and no telemetry. Nothing is sent to the
developer or to any third party.

## What leaves your machine

Only requests to the media you asked for:

- **Saving a file** asks the server that served it for the bytes, on the session
  the page already has.
- **Previewing** fetches the file or font so it can be shown.
- **Converting a font** fetches the font once more.
- **Assembling a stream** fetches the manifest, every segment and any key the
  page was already entitled to.

An add-on can name an endpoint to read, but that read happens in the page's own
session and its result only becomes rows in your panel.

## What is stored, and where

- **Detected media** lives in the browser's `storage.session`, one key per item,
  and is dropped when the tab navigates or closes, and when the browser exits.
- **Settings and your add-ons** live in `storage.sync`, which follows a
  signed-in browser profile.
- **Downloads** are ordinary files, saved where your browser downloads.

Nothing is written to a server. Poster frames are held in memory only.

## What the extension can see

It has `<all_urls>` host permissions, so it can read any page you visit. It
uses that to read response headers, sweep the document for media, and observe
the page's own `fetch`/XHR calls through a hook. It does not read page globals,
keystrokes, form fields or cookies, and it never modifies a request.

## Exports

The JSON export redacts the value of every query parameter at any depth, keeps
the names, and drops the tab id and timestamps. Paths and other metadata are
kept as they are, so treat an export as sensitive anyway.

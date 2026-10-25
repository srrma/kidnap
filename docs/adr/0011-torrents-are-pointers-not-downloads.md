# Torrents are pointers, not downloads

## Status

Accepted

## Context

Pages offer media as `.torrent` files and magnet links the way they offer
anything else: as addresses. The extension was blind to them — `torrent` was
missing from the classification table, so a page offering a torrent showed
nothing, the same failure shape as any missing media extension.

The obvious next step, joining the swarm and fetching the pieces, was
considered and rejected before any code was written.

## Decision

A torrent pointer is a media kind. `.torrent` files and magnet links are
detected, listed, previewed, saved and copied — and nothing more.
- A `.torrent` file is a small metadata document. It saves byte-for-byte
  through the download manager, like a PDF.
- A magnet link is the pointer itself. There is nothing to fetch; handing it
  to the download manager hands it to the OS torrent client, and Copy does the
  same job.
- The preview parses and shows the metadata — name, info hash, size, file
  list, trackers — so a user can tell whether this is the one they meant
  before committing. The parse is display-only.

Swarm participation is out of scope and stays out. BitTorrent means
announcing to trackers, talking to dozens of unrelated peers and uploading to
strangers; the extension's promise that nothing leaves the machine except
requests to pages the user is on and media URLs the user asked for would have
to be rewritten into asterisks. The platform agrees: MV3 extensions have no
socket API, and a swarm is long-lived stateful work in a runtime that
suspends the worker after thirty idle seconds. A native companion app is the
one thing this extension deliberately does not have. And the enforced no-DRM
stance is written into the store submission as a selling point; a media
sniffer with a built-in BitTorrent client would invite exactly the review
that stance exists to avoid.

The boundary is the DRM boundary turned inside out: where protected media is
marked and refused, torrent pointers are marked and handed off. The preview
says plainly what the extension did and did not do with it.

## Consequence

A magnet URI can carry a private tracker's passkey inside a `tr` parameter.
It is visible in the row and in the copy, because that is what the URI is,
and it is redacted along with every other query value in the JSON export.
A user pasting a copied magnet somewhere public should know they may be
sharing more than the hash.

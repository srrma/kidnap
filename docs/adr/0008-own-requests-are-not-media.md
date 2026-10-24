# Our own requests are not media

## Status

Accepted

## Context

The panel shows a thumbnail of every image it lists, and the browser fetches
that thumbnail like any other image. The network observer sees those requests
like any other request.

The panel is an extension page, so the browser attributes its requests to
whichever tab the panel is open against. A thumbnail therefore wrote a second
copy of the tab's media into that tab, from a detector that had no business
running at all.

## Decision

A response whose initiator is the extension's own origin is not media and is
not recorded.

## Reasoning

The observation is about the page, not about us. A request we made ourselves
carries no information about what the page contains: it is the same URL, from
the same list, fetched again so it can be drawn at 44 pixels.

The check is on the initiator rather than on the URL, because a URL cannot tell
the two apart. The page's own copy of a file and the panel's copy of it are the
same URL.

## Consequence

The extension's own traffic never appears in any list, and the video poster
frames, which are fetched by the panel from the media URL itself, do not add a
second copy of that video to the tab either.

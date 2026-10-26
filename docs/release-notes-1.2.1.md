# Release notes 1.2.1

Fixed: the media list holds its scroll position.

Every render of the panel detached the scrolling list from the document and
emptied it, which threw the scroll position away and rebuilt every row from
scratch — the keyed row-reuse the panel was designed around never actually
ran. Because the panel re-renders on a two-second poll and on every burst of
detections, the list snapped back to the top within seconds of any scroll.

Rows are reconciled in place now, and only the header, filters and queue are
swapped. Scrolling works, and video posters are no longer rebuilt (and their
decode results re-attached) on every render.

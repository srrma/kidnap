# Release notes 1.2.2

Fixed: the JSON export redacts the query of every url it carries, at any
depth.

The redaction pass looked only at the top-level url fields of an item. The
renditions of one post hang off the item as `variants`, and every variant's
url kept its full query string: live CDN signature tokens, user ids and
routing parameters, in the export most likely to be pasted into a public
issue.

The pass now walks the whole export — items, arrays, nested objects — and
redacts the query of every string that parses as a url with one. Prose and
queryless paths are untouched, and a magnet's query, passkey included, was
already redacted at the top level and still is.

Anyone who exported a list before this version should treat the variant urls
in that export as signed and private: reload the page, re-export, and discard
the old file.

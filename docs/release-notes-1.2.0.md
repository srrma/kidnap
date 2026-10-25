# Release notes 1.2.0

Torrent pointers are now a media kind, with no change in permissions and no
BitTorrent client in the extension.
- `.torrent` files are detected by extension and by the content type the
  server sends; magnet links are detected from the page's own links.
- A `.torrent` saves byte-for-byte through the download manager, like any
  other file. A magnet is the pointer itself: saving hands it to whatever the
  operating system opens it with.
- The preview parses the pointer and shows the name, the info hash, the size,
  the file list and the trackers. A magnet needs no fetch at all; a `.torrent`
  is read once, when the sheet opens.
- The swarm is never joined. The reasoning — privacy, platform, and the store
  position — is in ADR 0011.

One thing to know: a magnet URI can carry a private tracker's passkey in a
`tr` parameter. It shows in the row and in the copy, and the JSON export
redacts it like every other query value.

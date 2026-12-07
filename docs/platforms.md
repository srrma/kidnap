# Platform add-ons, and how current they are

Every built-in add-on maps one platform's responses onto media rows. Platform
APIs change without warning, and a fixture only proves that a rule reads the
shape that was captured. This file is the record of when each add-on was last
checked against the live site and what was found.

Last live check: **2026-12-07**, driving a signed-in Chrome over CDP.

## Method

1. Open the site in a real signed-in browser, with the DevTools protocol
   attached.
2. List the page's requests and save the JSON the feed actually loads
   (`captures/`, which is gitignored because a capture comes from a signed-in
   session).
3. Point `tests/live.test.ts` at the capture with the URL the browser
   requested, and run the built-in rules against it.

The URL matters: an add-on claims a request by host and path before it reads
the body, so a capture run under the wrong URL reports zero for a reason that
has nothing to do with the rules.

```bash
npx vitest run tests/live.test.ts --reporter=verbose
```

A capture is evidence about a site, not implementation. It is never committed,
and a rule is never written to match a hand-made one.

## Status

| Platform    | Add-on id                 | Claimed host/path                         | Checked on | Result                                   |
| ----------- | ------------------------- | ----------------------------------------- | ---------- | ---------------------------------------- |
| X           | `x`                       | `api.x.com/graphql/...`                   | 2026-12-07 | 55 rows from HomeTimeline                |
| Instagram   | `instagram-page`          | page payload (embedded)                   | 2026-12-07 | 23 rows from the home feed               |
| TikTok      | `tiktok`                  | `www.tiktok.com/api/...`                  | 2026-12-07 | 8 rows from the explore feed             |
| Imgur       | `imgur`                   | `api.imgur.com/post/v1/posts`             | 2026-12-07 | 60 rows from the homepage                |
| Behance     | `behance-page`            | page payload (embedded)                   | 2026-12-07 | 48 rows from the For You feed            |
| Pinterest   | `pinterest`               | `id.pinterest.com/resource/...`           | 2026-12-07 | 24 rows from the home feed, 1 from a pin |
| Bluesky     | `bsky`                    | `api.bsky.app/xrpc/app.bsky.feed.`        | 2026-12-07 | 29 rows from getFeed                     |
| Adobe Fonts | `adobe-fonts`             | `fonts.adobe.com/fonts/` (embedded)       | 2026-12-07 | 18 fonts from a family page              |
| Adobe Fonts | `adobe-fonts-collections` | `fonts.adobe.com/collections/` (embedded) | 2026-12-07 | 15 fonts from a collection page          |

## What changed, and why the rules changed with it

### X

The response moved in three places at once:

- The API is `api.x.com/graphql/...` now, not `x.com/i/api/...`. The add-on
  claims both, so a capture from either era is read.
- A timeline entry wraps a tweet as `entries[].content.content.tweet_results`
  rather than `entries[].content.itemContent.tweet_results`.
- The media moved from `result.legacy.extended_entities.media[]` to
  `result.media_entities2[]` on the tweet result, and the tweet's own text,
  date and id are now `details.full_text`, `details.created_at_ms` and
  `rest_id`.

The media object itself did not change, so the old specs (one for media beside
the text, one for media inside `legacy`) still read old responses, and a third
set of specs reads the current one. The old fixtures and the live capture both
pass.

Not re-checked live: a tweet opened directly (the `data.tweetResult.result`
root), quoted tweets in the current shape, and the `twitter.com` host alias.

### Instagram

The home feed arrives server-rendered into the page, inside Relay
`<script type="application/json">` payloads. The media sits under the same
`xdt_api__v1__feed...` keys the API rules already name, one fixed envelope
deeper (`require[0][3][0].__bbox.require[0][3][1].__bbox.result.data`).

The embedded reader used to stop at the first marker. A page carries several
JSON payloads, and the first is a stories tray, so it now reads every
occurrence and runs the rules against each. The add-on is separate from the API
one because `apiPaths` gates the embedded path too: a rule that only claims
`/api/` would never see the document.

Not re-checked live: explore, reels, carousels inside the current page payload,
and `threads.net`, which shares the add-on.

### Imgur

The homepage asks `/post/v1/posts` now, and the response is a bare array of
posts with the file under `cover.url`. The old `/3/` endpoints still answer but
carry tags and configuration rather than a media feed. Both are kept.

Reading a bare array needed a language addition: `at: "[]"` fans out over the
response root.

### Behance

The For You feed is rendered into one inline JSON script (`{"gates":...}`)
instead of being fetched through `/v3/graphql`, whose calls now carry viewer
flags and ads. The project entities are at
`activity.foryou.forYouFeed.nodes[].entity` and
`activity.foryou.lastSeenItems[].entity`, with `publishedOn` as epoch seconds
where the API spelling was an ISO string. The embedded add-on is separate from
the API one for the same `apiPaths` reason as Instagram.

### No change needed

- **TikTok** still serves `itemList[].video.playAddr` on the explore feed, and
  the item detail shape is still `itemStruct.video.playAddr.urlList[0]`.
- **Pinterest** still answers `/resource/.../get/` with `resource_response.data`
  holding pins whose `images.orig` is the original. A single pin opened
  directly answers with one object rather than a list, so a rule for that was
  added.
- **Bluesky** still serves embed images at `feed[].post.embed.images[]` and the
  video playlist at `feed[].post.embed.playlist`.
- **Adobe Fonts** still renders its family and collection payloads into the
  page, and both markers still match. A family page yielded 18 fonts, matching
  the `matched_font_count` its own payload declares.

## The built extension, in a real browser

The captures above prove the rules, not the product. The rebuilt extension was
also loaded into a signed-in Chrome and left running on each site, and what it
stored was read back from its own service worker. Second check, same day.

| Target              | Items stored | From add-ons | What the add-on rows carried              |
| ------------------- | ------------ | ------------ | ----------------------------------------- |
| X                   | 116          | 47           | author, group, permalink, stream variants |
| Instagram           | 64           | 22           | author, post permalink                    |
| TikTok              | ~80          | ~50          | author, caption, permalink                |
| Imgur               | 116          | 60           | caption, permalink                        |
| Pinterest           | 180          | 24           | author, pin permalink                     |
| Behance             | 364          | 24           | author, gallery permalink                 |
| Bluesky             | 39           | 25           | author, post permalink                    |
| Adobe Fonts         | 27           | 18           | font name, designer, mime                 |
| Wikipedia (generic) | 208          | --           | images, documents, audio, video           |
| MDN (generic)       | 23           | --           | images, video, fonts, a document          |
| A direct `.mp4`     | 1            | --           | video, mime, name                         |
| A PDF               | 1            | --           | document, mime, name                      |
| YouTube (generic)   | 5            | --           | images and a font only                    |

The panel itself was driven live on the X tab: 113 consolidated rows across the
filters, and a video row's preview offered five renditions, the highest-bitrate
first.

Two honest notes from that run:

- The PDF was missed on its first load and found on reload. Its request arrived
  while the service worker was starting, which is the documented limit in
  [LIMITATIONS.md](../LIMITATIONS.md), not a rule problem.
- YouTube's player fetches ranged, MSE-delivered segments, which the noise
  filter drops on purpose (a byte-range request is never a whole file). The
  page still yields its images and fonts; the playable stream does not appear.
  That is the `blob:`/MediaSource limit stated in the same file.

## Known gaps

- Signed-out surfaces and locale-specific hosts (`id.pinterest.com` was the one
  checked) can differ.
- A live check proves the rules read today's payload; it does not prove the
  media URL behind it still downloads. The URL is the site's to expire.
- Captures are personal and are never committed. To repeat a check, capture
  again and write the URL and file name into `captures/index.json`.

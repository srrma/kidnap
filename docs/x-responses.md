# X responses

The endpoints X serves its timelines from, and where the media sits inside
each of them. This is the record that stops the next person re-deriving the
same shapes.

The rules in `src/addons/builtin.ts` are written against these shapes, and the
fixtures in `tests/fixtures/x-*.json` are captured responses.

## The two depths

X serves the same tweet object from every endpoint, but the media sits at a
different depth in the tweet depending on the endpoint.

**Beside the text.** The tweet object carries `extended_entities` next to
`legacy`.

```json
{ "core": {}, "legacy": {}, "extended_entities": { "media": [] } }
```

**Inside the text.** The tweet object carries `legacy`, and `extended_entities`
is a field of it.

```json
{ "core": {}, "legacy": { "full_text": "", "extended_entities": {} } }
```

The difference moves the tweet one step further away in the second shape, so
every caret count in the nested rule is one higher than in the sibling rule. A
rule written for one and used against the other reads the wrong object and
finds nothing, which is the quietest way an add-on can fail.

## The endpoints

| Endpoint                           | Surface                            | Root                                                                                                                         |
| ---------------------------------- | ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| TweetDetail                        | a tweet opened directly            | `data.tweetResult.result`                                                                                                    |
| ThreadedConversation               | a conversation opened from a tweet | `data.threaded_conversation.instructions[].entries[].content.itemContent.item`                                               |
| ThreadedConversationWithInjections | a conversation on the current site | `data.threaded_conversation_with_injections_v2.instructions[].entries[].content.itemContent.tweet_results.result`            |
| HomeTimeline                       | the signed-in home feed            | `data.home.home_timeline_urt.instructions[].entries[].content.itemContent.tweet_results.result`                              |
| Bookmarks                          | saved tweets                       | `data.bookmark_timeline_v2.timeline.instructions[].entries[].content.itemContent.tweet_results.result`                       |
| SearchTimeline                     | search                             | `data.search_by_raw_query.search_timeline.timeline.instructions[].entries[].content.itemContent.tweet_results.result`        |
| UserOriginalsTimeline              | a profile                          | `data.user.result.timeline.timeline.instructions[].entries[].content.itemContent.tweet_results.result`                       |
| UserVideoTimeline                  | a profile's media tab              | `data.user.result.timeline.timeline.instructions[].entries[].content.itemContent.tweet_results.result`                       |
| ExplorePage                        | explore                            | `data.explore_page.body.initialTimeline.timeline.timeline.instructions[].entries[].content.itemContent.tweet_results.result` |

A profile's timeline has a second shape on the same endpoint,
`...entries[].content.items[].item.itemContent.tweet_results.result`, which
carries the same tweet. The extra segments sit above the tweet, so the caret
counts are unchanged and the same rule reads both.

## Quoted tweets

A quoted tweet arrives as a whole second result object under the tweet quoting
it, with its own `legacy` and its own media.

```
...tweet_results.result.quoted_status_result.result.legacy
```

The extra segments sit between the quoting tweet and the quoted one, so the
quoted tweet's own `legacy` is exactly as far from the media as the quoting
tweet's would be. The same rule reads both, and the quoted tweet is filed
under its own permalink rather than the quoting tweet's.

## The media object

A media object carries its own id, its type, and the poster frame.

```json
{
  "id_str": "1900000000000000001",
  "type": "video",
  "media_url_https": "https://pbs.twimg.com/ext_tw_video_thumb/abc.jpg",
  "original_info": { "width": 1920, "height": 1080 },
  "video_info": {
    "duration_millis": 7400,
    "variants": [
      { "bitrate": 256000, "url": "https://video.twimg.com/.../low.mp4" },
      { "bitrate": 2176000, "url": "https://video.twimg.com/.../high.mp4" }
    ]
  }
}
```

Three things about it are worth writing down:
- `duration_millis` is milliseconds. The rule sets `timeFormat` to
  `epoch-millis`, which is also how the duration ends up in seconds.
- `created_at` is a date string in Twitter's own format, not an epoch. It is
  read as a date and written back as an ISO instant.
- A video carries a `media_url_https` too, so without a guard on `type` the
  poster frame is offered as if it were a rendition and every video arrives
  twice.

A variant can be an HLS playlist rather than a file, with a content type of
`application/x-mpegURL`. The extension classifies that as a stream and offers
to assemble it rather than to save the playlist.

## The rules

`src/addons/builtin.ts` writes the media spec twice, once for each depth, and
the rules for one depth are the rules for the other with every caret count one
higher. A fourth shape, a quoted tweet, needs no rules of its own.

The fixtures are `x-status.json`, `x-photo-status.json`, `x-thread.json`,
`x-tweet-detail.json`, `x-live-tweet-detail.json`, `x-home-timeline.json`,
`x-bookmarks.json`, `x-search-timeline.json`, `x-user-timeline.json` and
`x-user-video-timeline.json`, one per surface.

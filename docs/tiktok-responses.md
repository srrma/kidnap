# TikTok responses

The two shapes TikTok serves its items in, recorded because a rule written for
one reads nothing out of the other. The rules in `src/addons/builtin.ts` cover
both, and the fixtures in `tests/fixtures/tiktok-*.json` are captured
responses.

## The two shapes

**The feed.** Items arrive in a list, and the video's address is the string
`playAddr` itself.

```json
{
  "itemList": [
    {
      "id": "7400000000000000000",
      "desc": "a caption",
      "author": { "uniqueId": "someone" },
      "video": {
        "playAddr": "https://v16-webapp.tiktok.com/...",
        "width": 576,
        "height": 1024,
        "duration": 14,
        "cover": "https://p16-sign-sg.tiktokcdn.com/..."
      }
    }
  ]
}
```

**The item detail.** One item arrives wrapped in `itemStruct`, and the address
is a list under `playAddr.urlList`.

```json
{
  "itemStruct": {
    "id": "7400000000000000000",
    "video": {
      "playAddr": { "urlList": ["https://v16-webapp.tiktok.com/..."] }
    }
  }
}
```

The same field holds a plain string on one surface and an object with a list on
the other. A rule written for the detail shape reads `playAddr.urlList[0]`,
which is not there in the feed, and a rule written for the feed reads
`playAddr` as a string, which is not a URL in the detail. Both rules ship, one
per shape.

## The address has no file name

A TikTok video address ends in a token, not a file name. Nothing about the URL
says what it is, so the row would be dropped for having nothing to name it
after. The rule asserts the content type instead:

```json
"mime": { "literal": "video/mp4" }
```

## The permalink

The payload carries the author handle and the item id but no link, so the
permalink is assembled:

```
https://www.tiktok.com/@{handle}/video/{id}
```

## Timestamps

`createTime` is epoch seconds, so the rule sets `timeFormat` to
`epoch-seconds`.

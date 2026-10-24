# Imgur responses

The shapes Imgur serves its galleries and its feed in, recorded because the
feed and the gallery differ by more than the path. The rules in
`src/addons/builtin.ts` cover both, and the fixtures in
`tests/fixtures/imgur-*.json` are captured responses.

## The gallery

A gallery post arrives under `data`, and its images are in `data.images[]`.
Each image carries its own `link` and `type`.

```json
{
  "data": {
    "id": "Xy9zK2p",
    "title": "a gallery",
    "account_url": "someone",
    "images": [
      { "id": "one", "link": "https://i.imgur.com/one.jpg", "type": "image/jpeg" },
      { "id": "two", "link": "https://i.imgur.com/two.png", "type": "image/png" }
    ]
  }
}
```

A single-image post carries the file on the post itself as `mp4`, with no
`images` list at all. The two are separate rules on the same `data` root: one
reads `mp4`, the other fans out over `data.images[]`.

## The feed

The feed wraps posts under tag galleries, one level deeper than a gallery:

```json
{
  "data": {
    "galleries": [{ "topPost": { "id": "2w2AkVl", "link": "https://i.imgur.com/2w2AkVl.mp4" } }]
  }
}
```

Each tag carries the post it is showing in `topPost`, and the post's own
`link` is the file itself.

## A link is not always a file

A post's `link` sometimes points at an imgur.com page rather than a file on
`i.imgur.com`. A page is not media, and the rule does not get to decide
otherwise: the classifier drops it, and the row count in the feed test pins
that behaviour (three posts in, two rows out).

## Timestamps and permalinks

`datetime` is epoch seconds, so `timeFormat` is `epoch-seconds`. The permalink
is `https://imgur.com/{id}`, built from the post id the payload does carry.

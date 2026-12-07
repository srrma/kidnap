# Changelog

## 2.0.0 -- 2026-12-07

A ground-up rebuild with the same product contract, verified again against the
live sites.

- The same five detection sources, the same add-on language, the same panel,
  the same stream assembly and font conversion.
- The built-in add-ons were checked against live sites, and X, Imgur, Behance
  and Instagram had moved:
  - **X** now serves its timelines from `api.x.com/graphql/...`, keeps media in
    `media_entities2` on the tweet result, and moved the text and date to
    `details`.
  - **Imgur** serves its homepage from `/post/v1/posts` as a bare array, with
    the file under `cover`.
  - **Behance** renders its feed into one inline JSON payload instead of
    fetching it through `/v3/graphql`.
  - **Instagram** server-renders its feed into Relay payloads; the add-on now
    reads every embedded payload instead of the first.
- The path language now accepts numeric indices in `at`, and a bare `[]` fans
  out over a response whose root is an array.
- Pinterest gained a rule for a single pin opened directly. TikTok, Bluesky,
  Adobe Fonts and the remaining Pinterest and Instagram surfaces were checked
  and needed no rule change.

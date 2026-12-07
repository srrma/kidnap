---

name: kidnap-addon
description: Use when adding, fixing, or reviewing a Kidnap add-on in src/addons/builtin.ts for a website. Covers capturing a site's real responses, writing rules that actually match them, cutting fixtures from captures, and proving the add-on extracts rows. Use when asked to add support for a site or platform, when a site shows no media, when an add-on extracts zero rows, or when reviewing whether an add-on is real.
---

# Writing a Kidnap add-on

Add-ons are JSON that maps a site's responses onto media rows. The format is in
[docs/add-ons.md](../../docs/add-ons.md). This is about the part the format cannot tell
you: how to know the rule is right.

## The one rule

**Never write a path you have not seen in a real response.**

Three add-ons once shipped in this lineage that matched nothing at all, and
every one of them had a passing test. Their fixtures had been written by hand
to match the rule they were testing, which proves nothing. Capture first.

## Before anything else

Decide how much of the site you can see:

- Signed in. Drive the browser the user is already signed into (CDP is the
  easiest way) and save the responses the page actually loads.
- Signed out, with no cookies. Bluesky, Imgur and Pinterest all serve media
  without an account, and a signed-out session is a more honest thing to map,
  because it is what most people actually use.
- Neither works, in which case stop and say so. Do not write rules from a login
  page.

## Workflow

### 1. Capture the site

Open the site in a real browser with the response bodies recorded. For each
surface you care about -- feed, search, a post opened directly -- record which
endpoints the page actually requested. The record of what was captured is the
evidence a rule is written against.

Two things that will waste an hour if you do not know them:

- A capture that finds zero endpoints is evidence about your filter, not about
  the site. Behance moved to `/v3/` and matched nothing until the filter did.
- Surfaces that share an endpoint name share one saved body. Behance's feed and
  search are both `/v3/graphql`, so capture them in separate runs to see both.

### 2. Measure before you write a rule

Point a scratch test at the capture and at the URL the site actually requested,
and run it. `tests/live.test.ts` does exactly this for every capture listed in
`captures/index.json`, and prints the row count and a few names.

Use the URL the site actually requested. An add-on claims a request by **host
and path before it reads a body**, so a fixture run under the wrong URL reports
zero for a reason that has nothing to do with the rules.

### 3. Write the rule

One media spec, several paths. Sites usually differ by the path to a media
object and nowhere else:

```ts
at: 'data.feed.nodes[].media'; // feed
at: 'data.search.nodes[].media'; // search: same object, one segment different
```

Keep the old spelling too when a site has plausibly migrated. It costs a line
and costs nothing at runtime.

### 4. Cut the fixture from the capture

Never hand-write one. Generate it, keep only the fields the rules read, and
assert the extraction count in the test so a regression is visible.

### 5. Assert what you cannot see

Anything the capture showed only by its ordering or its position deserves a
test, because it fails silently:

```ts
// Behance: the original cover leads the rendition list.
expect(node.covers.allAvailable[0].url).toContain('/original_webp/');
```

### 6. Write the record

Update [docs/platforms.md](../../docs/platforms.md): the endpoint, the path,
what was captured, what is verified, and the date. Those records are what stop
the next person re-deriving the same shapes.

## Traps

Each of these cost a real bug in this lineage.

| Trap                                                            | What happens                                     | Guard                                                                        |
| --------------------------------------------------------------- | ------------------------------------------------ | ---------------------------------------------------------------------------- |
| Fixture written to match the rule                               | Test passes, add-on matches nothing              | Fixture comes from a capture                                                 |
| Endpoint a browser never calls                                  | Rule is plausible and inert                      | Check the endpoint appears in a capture                                      |
| Shape moved                                                     | Rule silently stops matching                     | Capture again when a site goes quiet; fixture fails                          |
| `video_versions[]` collapses a level                            | `^^^` reaches the wrong object                   | `images.a.b[]` keeps `a` as a step; `video[]` does not                       |
| Extensionless CDN URL                                           | Rows dropped by `classify`                       | Assert the mime                                                              |
| Key begins with a digit                                         | Path cannot address it                           | Document it; do not widen the parser for one site                            |
| Keys are dynamic (`440453718`)                                  | Path cannot be written at all                    | Needs a language change, not a rule                                          |
| Poster offered as a second image                                | Every video arrives twice                        | Guard the photo rule on the video field                                      |
| Two depths for the same platform                                | The rule reads the wrong object                  | One spec per depth; see platforms.md                                         |
| The same field is a string on one surface and a list on another | The rule reads a field that is not there         | One rule per surface                                                         |
| The address has no file name                                    | Row dropped for having nothing to name it after  | Assert the content type                                                      |
| The feed is server-rendered                                     | No XHR carries it, so the rule never sees a body | Search the page for an inline JSON payload and use `embedded`                |
| Several JSON payloads on one page                               | The marker stops at the wrong one                | The engine reads every occurrence; make the marker match the payload's start |
| Relay envelope                                                  | Data is under fixed array indices                | `at` may index arrays; do not count indices as caret levels                  |

## When zero rows is the answer

**Remove the add-on and document it.** That is not a failure. Removing is
better than leaving a rule because:

- a rule that matches nothing costs a reviewer real time;
- an add-on in the list is a claim the product cannot back up;
- the media is usually still found by the sniffer or the document scraper, so
  nothing is lost but the claim.

Say plainly which of these you found: the site sends no media in any response,
it sends it in a shape a path cannot name, it is server-rendered, or it is
gated.

## Finishing

```bash
npm run verify          # typecheck, lint, test, contrast, build
npm run e2e             # the built extension, in a real browser
```

Then update `docs/platforms.md` and, if the shape needs explaining,
`docs/add-ons.md`.

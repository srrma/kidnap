# Contributing

## Setup

```bash
npm install
npm run verify
```

`npm install` needs `--legacy-peer-deps`, which `.npmrc` already sets. npm 10.9
crashes resolving vitest 4's optional peer graph, and the flag avoids it. Remove
it once that is fixed upstream.

## Before you change anything

Read `docs/design.md`, `docs/spec.md` and `docs/decisions.md`. They record
decisions and the reasons, which is usually faster than working out why
something is the way it is.

## Rules that are not negotiable

- `src/core/` is pure. It imports nothing from `chrome.*` and nothing from the
  DOM. If a change makes it impure, the change is in the wrong file.
- `src/bus/protocol.ts` is the only place a cross-context payload is declared.
  Never cast a payload with `as`; if the type is wrong, fix the protocol.
- Add-ons are JSON. An add-on that needs code is the wrong shape.
- Comments explain behavior, an invariant, or a non-obvious reason. Nothing
  else, and never anything about how the code came to be written.
- No new runtime dependency without discussing it first. Two ship:
  `mediabunny`, because hand-rolling a container parser is worse, and
  `wawoff2`, whose wasm binding is copied into the sandbox verbatim because
  inlining it breaks its runtime.

## Verification

```bash
npm run verify   # typecheck, lint, test, contrast, build
npm run e2e      # the built extension, driven in a real browser
```

`npm run verify` proves the rules are right. `npm run e2e` proves the product
is: it serves a page with media on it, loads the built extension into a real
Chromium, and drives the panel the way a person would, ending with a file in
the download folder.

The page hook is held to an 8 KB gzipped budget, because it is injected into
every page on every site. `npm run check:budget` measures it after a build, and
`npm run verify` runs that for you.

```bash
gzip -c dist/page-hook.js | wc -c
```

## Add-ons

Read `skills/kidnap-addon/SKILL.md` before adding or changing one. The short
version: never write a path you have not seen in a captured response, and never
write a fixture to match a rule you are testing.

## Storage

Every mutation of a tab's media goes through `src/store/tab.ts`. A
read-modify-write done elsewhere races with a detector and silently drops an
item. The shape (one key per item, a batched index, a per-tab queue) is
recorded in `docs/decisions.md` and is not open for local reinterpretation.

## Commits

Subject in the imperative, under 72 characters. A body only for what the diff
cannot show: a constraint, an invariant, a reason. One logical change per
commit, and each commit passes `npm run verify` on its own.

Cutting a release is a manual process with no CI behind it; [RELEASING.md](RELEASING.md)
has the steps.

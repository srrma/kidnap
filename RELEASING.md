# Releasing

Kidnap is released from this repository as a tagged source snapshot. There is
no CI and no prebuilt archive: the person who wants the extension builds it,
and the release notes say so. GitHub's own source archives (`zip`/`tar.gz`) are
the only attached files.

## Before tagging

1. Bump `version` in `package.json`. Both manifests are stamped from it at
   build time, so there is nowhere else to change.
2. Update [CHANGELOG.md](CHANGELOG.md) with what changed, in the imperative.
3. Write the release notes in `docs/releases/v<version>.md`. The first heading
   is the release title and the rest is the body GitHub shows.
4. Run the whole gate:

   ```bash
   npm run verify
   npm run e2e
   ```

5. Commit it all on a branch and merge to `main`.

## Tag and publish

```bash
git tag -a v2.0.0 -m "Kidnap 2.0.0"
git push origin main
git push origin v2.0.0
gh release create v2.0.0 \
  --title "Kidnap 2.0.0" \
  --notes-file docs/releases/v2.0.0.md
```

A tag that disagrees with `package.json` is the one mistake worth catching by
hand: GitHub will happily show a release named one version for a build that
stamps another.

## After

- The release page is the source snapshot. Nothing needs uploading.
- If a release is wrong, delete the tag and the release and cut it again; a
  moved tag is worse than a deleted one.

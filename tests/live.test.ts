/**
 * Runs the built-in add-ons against response captures taken from live sites.
 *
 * Captures live in `captures/`, which is gitignored: they come from signed-in
 * sessions and carry whatever the account can see. `captures/index.json` maps
 * each saved body to the URL the browser actually requested, because an
 * add-on claims a request by host and path before it reads the body -- a
 * capture run under the wrong URL reports zero for a reason that has nothing
 * to do with the rules.
 *
 * With no captures the whole suite is skipped, so a clean clone still runs
 * `npm test` to completion.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BUILTIN_ADDONS } from '../src/addons/builtin';
import { AddonRegistry } from '../src/addons/engine';

interface Capture {
  file: string;
  url: string;
  /** `html` for a page an embedded add-on reads, `json` otherwise. */
  type?: 'json' | 'html';
}

const directory = resolve(import.meta.dirname, '../captures');
const indexPath = resolve(directory, 'index.json');
const captures: Capture[] = existsSync(indexPath)
  ? (JSON.parse(readFileSync(indexPath, 'utf8')) as Capture[])
  : [];

const registry = new AddonRegistry(BUILTIN_ADDONS);

describe.skipIf(captures.length === 0)('the built-in add-ons against live captures', () => {
  for (const capture of captures) {
    it(`${capture.file} yields rows`, () => {
      const text = readFileSync(resolve(directory, capture.file), 'utf8');
      const items =
        capture.type === 'html'
          ? registry.extractText(capture.url, text, 1)
          : registry.extract(capture.url, JSON.parse(text), 1);

      const names = [...new Set(items.map((item) => item.name ?? item.url))].slice(0, 8);
      console.log(`  ${capture.file}: ${items.length} rows  ${names.join(' | ')}`);

      expect(items.length).toBeGreaterThan(0);
    });
  }
});

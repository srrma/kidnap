/**
 * A scratch harness for measuring an add-on rule against a captured response.
 *
 * Copy it to tests/dbg.test.ts, point the two constants at the capture and at
 * the URL the site actually requested, then:
 *
 *   npx vitest run tests/dbg.test.ts
 *
 * It prints the rows the rules produce and how many of them carry an author.
 * A rule can report zero on its own fixture when the fixture is exercised
 * under the wrong URL, because an add-on claims a request by host and path
 * before it reads a body.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { it } from 'vitest';
import { BUILTIN_ADDONS } from '../src/addons/builtin';
import { AddonRegistry } from '../src/addons/engine';

const FIXTURE = resolve(import.meta.dirname, 'fixtures/x-status.json');
const URL_UNDER_TEST = 'https://x.com/i/api/graphql';

const registry = new AddonRegistry(BUILTIN_ADDONS);

it('measure', () => {
  const body = JSON.parse(readFileSync(FIXTURE, 'utf8'));
  const items = registry.extract(URL_UNDER_TEST, body, 1);
  console.log(`rows: ${items.length}`);
  for (const item of items) {
    console.log(
      `  ${item.kind} ${item.url.slice(0, 80)} author=${item.author ?? '-'} group=${item.groupId ?? '-'}`,
    );
  }
});

/**
 * Keeps the page hook small.
 *
 *   node scripts/check-budget.mjs
 *
 * The hook is injected into every page on every site, so a regression here is
 * felt everywhere. It is measured after the build rather than assumed, and the
 * check runs as part of `npm run verify`.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

const BUDGET = 8 * 1024;
const file = resolve(import.meta.dirname, '../dist/page-hook.js');
const bytes = gzipSync(readFileSync(file)).length;

console.log(`page-hook.js gzipped: ${bytes} bytes (budget ${BUDGET})`);
if (bytes > BUDGET) {
  console.error('the page hook grew past its budget');
  process.exit(1);
}

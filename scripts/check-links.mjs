/**
 * Checks that every local link in the Markdown resolves.
 *
 *   node scripts/check-links.mjs
 *
 * Docs rot fastest at their links: a file moves and the page that pointed at
 * it keeps rendering. This walks every .md file in the repository, skips
 * external URLs, and fails on a relative target that does not exist.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const SKIP = new Set(['node_modules', '.git', 'dist', 'artifacts', 'coverage', 'captures']);

function markdownFiles(directory) {
  const out = [];
  for (const entry of readdirSync(directory)) {
    if (SKIP.has(entry)) continue;
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) out.push(...markdownFiles(path));
    else if (entry.endsWith('.md')) out.push(path);
  }
  return out;
}

let broken = 0;
let checked = 0;

for (const file of markdownFiles(root)) {
  const text = readFileSync(file, 'utf8');
  for (const match of text.matchAll(/\]\(([^)#]+)(?:#[^)]*)?\)/g)) {
    const target = match[1];
    if (/^(https?:|mailto:)/.test(target)) continue;
    checked += 1;
    if (!existsSync(resolve(dirname(file), target))) {
      broken += 1;
      console.error(`${file.slice(root.length + 1)} -> ${target}`);
    }
  }
}

console.log(`${checked} local links checked, ${broken} broken`);
process.exit(broken === 0 ? 0 : 1);

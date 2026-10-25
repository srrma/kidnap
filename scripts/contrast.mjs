/**
 * A contrast check for the design tokens.
 *
 *   node scripts/contrast.mjs
 *
 * Every text pairing the panel ships is listed here with the ratio it has to
 * beat. A change to a token that pushes a pairing under its threshold fails
 * the script, so contrast is a checked property of the stylesheet rather than
 * something a reviewer has to remember to look at.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const tokens = readFileSync(resolve(import.meta.dirname, '../src/panel/tokens.css'), 'utf8');

function channel(value) {
  const n = value / 255;
  return n <= 0.03928 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
}

function luminance(hex) {
  const clean = hex.replace('#', '');
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function ratio(a, b) {
  const first = luminance(a);
  const second = luminance(b);
  const light = Math.max(first, second);
  const dark = Math.min(first, second);
  return (light + 0.05) / (dark + 0.05);
}

/** Every block of the stylesheet that defines a theme. */
function blocks() {
  const out = [];
  const pattern = /(:root(?:\[[^\]]*\])?)\s*\{([^}]*)\}/g;
  let match = pattern.exec(tokens);
  while (match) {
    out.push({ selector: match[1], body: match[2] });
    match = pattern.exec(tokens);
  }
  return out;
}

function variablesOf(body) {
  const out = new Map();
  const pattern = /--([a-z-]+):\s*([^;]+);/g;
  let match = pattern.exec(body);
  while (match) {
    out.set(match[1], match[2].trim());
    match = pattern.exec(body);
  }
  return out;
}

const themes = blocks().map((block) => ({
  name: block.selector,
  vars: variablesOf(block.body),
}));

/*
 * A pairing, and the ratio it has to beat. Normal text needs 4.5:1; text at
 * 18px or larger, and bold text at 14px or larger, needs 3:1.
 */
const PAIRS = [
  ['text', 'bg', 4.5, 'body text on the page background'],
  ['text', 'surface', 4.5, 'body text on a raised strip'],
  ['text-muted', 'bg', 4.5, 'the summary line under a row'],
  ['text-muted', 'surface', 4.5, 'the summary line on a raised strip'],
  ['text-faint', 'surface', 4.5, 'the detail line of a protected row'],
  ['text-faint', 'bg', 4.5, 'the count on a filter tab'],
  ['accent', 'bg', 3, 'the accent border and focus ring'],
  ['on-accent', 'accent', 4.5, 'a label on an accent-filled control'],
  ['kind-image', 'surface', 4.5, 'the IMAGE badge'],
  ['kind-video', 'surface', 4.5, 'the VIDEO badge'],
  ['kind-audio', 'surface', 4.5, 'the AUDIO badge'],
  ['kind-stream', 'surface', 4.5, 'the STREAM badge'],
  ['kind-document', 'surface', 4.5, 'the FILE badge'],
  ['kind-torrent', 'surface', 4.5, 'the TORRENT badge'],
];

let failures = 0;

for (const theme of themes) {
  const label =
    theme.name === ':root' ? 'light' : theme.name.replace(':root', '').replace(/[[\]]/g, '');
  console.log(`\n${label}`);
  for (const [fg, bg, minimum, why] of PAIRS) {
    const foreground = theme.vars.get(fg);
    const background = theme.vars.get(bg);
    if (!foreground || !background) continue;
    const value = ratio(foreground, background);
    const ok = value >= minimum;
    if (!ok) failures += 1;
    console.log(
      `  ${ok ? 'PASS' : 'FAIL'}  ${fg} on ${bg}  ${value.toFixed(2)}:1  (needs ${minimum}:1)  ${why}`,
    );
  }
}

console.log(
  failures === 0 ? '\nall pairs pass' : `\n${failures} pairing(s) below the threshold`,
);
process.exit(failures === 0 ? 0 : 1);

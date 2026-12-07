/**
 * Draws the icon set from scratch so the repository carries no binary asset
 * that nobody can regenerate. Standard library only.
 *
 *   node scripts/make-icons.mjs
 *
 * The mark is a bold K, drawn in normalised space so every size is the same
 * drawing rather than a scaled one. The K is the product's initial and the
 * only shape that stays legible at 16 pixels; the earlier download glyph read
 * as "some downloader", which is every extension.
 */
import { mkdirSync, writeFileSync } from 'node:fs';

import { clamp01, encodePng, roundRect, segment } from './lib/png.mjs';

const ACCENT = [211, 32, 64];
const BG_TOP = [40, 24, 32];
const BG_BOTTOM = [17, 13, 18];

/**
 * The glyph: a stem and two arms.
 *
 * The strokes are heavy on purpose. At 16 pixels a half width of 0.12 is two
 * pixels, which is the thinnest a diagonal survives antialiasing; the arms
 * stop short of the plate's edge so the mark has air around it.
 */
function glyph(x, y) {
  const weight = 0.12;
  const stem = segment(x, y, -0.4, -0.58, -0.4, 0.58, weight);
  const upper = segment(x, y, -0.4, 0, 0.34, -0.58, weight);
  const lower = segment(x, y, -0.4, 0, 0.3, 0.58, weight);
  return Math.min(stem, upper, lower);
}

function render(size) {
  const pixels = Buffer.alloc(size * size * 4);
  const feather = 2 / size;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const nx = ((x + 0.5) / size) * 2 - 1;
      const ny = ((y + 0.5) / size) * 2 - 1;

      const plateAlpha = clamp01(0.5 - roundRect(nx, ny, 0.94, 0.94, 0.44) / feather);
      const markAlpha = clamp01(0.5 - glyph(nx, ny) / feather);

      const t = (ny + 1) / 2;
      const i = (y * size + x) * 4;
      for (let c = 0; c < 3; c += 1) {
        const base = BG_TOP[c] + (BG_BOTTOM[c] - BG_TOP[c]) * t;
        pixels[i + c] = Math.round(base + (ACCENT[c] - base) * markAlpha);
      }
      pixels[i + 3] = Math.round(plateAlpha * 255);
    }
  }
  return pixels;
}

mkdirSync(new URL('../icons/', import.meta.url), { recursive: true });
for (const size of [16, 32, 48, 128]) {
  const png = encodePng(size, size, render(size));
  writeFileSync(new URL(`../icons/${size}.png`, import.meta.url), png);
  console.log(`icons/${size}.png  ${png.length} bytes`);
}

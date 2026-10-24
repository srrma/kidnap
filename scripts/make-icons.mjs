/**
 * Draws the icon set from scratch so the repository carries no binary asset
 * that nobody can regenerate. Standard library only.
 *
 *   node scripts/make-icons.mjs
 *
 * The mark is a download glyph: a stem and a head over a baseline. It is drawn
 * in normalised space, so every size is the same drawing rather than a scaled
 * one, which is what keeps the 16 pixel icon legible.
 */
import { mkdirSync, writeFileSync } from 'node:fs';

import { clamp01, encodePng, roundRect, segment } from './lib/png.mjs';

const ACCENT = [211, 32, 64];
const BG_TOP = [40, 24, 32];
const BG_BOTTOM = [17, 13, 18];

/** Distance to a filled triangle: negative inside. */
function triangle(px, py, points) {
  let winding = 0;
  let best = Infinity;

  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const cross = (b[0] - a[0]) * (py - a[1]) - (b[1] - a[1]) * (px - a[0]);
    if (cross !== 0) {
      const sign = cross > 0 ? 1 : -1;
      if (winding === 0) winding = sign;
      else if (sign !== winding) winding = 2;
    }
    best = Math.min(best, segment(px, py, a[0], a[1], b[0], b[1], 0));
  }

  return winding === 2 ? best : -best;
}

/** The glyph, in normalised coordinates from -1 to 1. */
function glyph(x, y) {
  const stem = 0.09;
  const head = [
    [-0.26, -0.06],
    [0.26, -0.06],
    [0, 0.36],
  ];
  const stemBar = segment(x, y, 0, -0.66, 0, -0.02, stem);
  const arrowHead = triangle(x, y, head);
  const baseline = segment(x, y, -0.44, 0.58, 0.44, 0.58, 0.075);
  return Math.min(stemBar, arrowHead, baseline);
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

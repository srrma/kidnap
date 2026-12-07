# Design

A tool panel used many times a day. It should feel like something the system
already has -- sheets, grouped lists, system typography -- with expression
spent only where shape carries meaning.

## Dials

**ENERGY 1 / RHYTHM 2 / MOTION 1.**

- Energy 1: quiet surfaces, one accent, no decorative colour.
- Rhythm 2: an even vertical beat in the list, a tighter one in the chrome.
- Motion 1: hover and state changes only. Nothing loops except an
  indeterminate progress bar, and that stops under `prefers-reduced-motion`.

## Structure

Apple HIG is the skeleton: a compact top bar, a filter strip, one scrolling
list, and a bottom sheet for anything that needs more room. Material 3
Expressive is the vocabulary for the few places shape means something -- pills
for filters and the primary action, a grabber on the sheet, a large radius on
the sheet and a small one on content.

## Colour

Two themes, both first class. One accent, spent on the primary action and the
active filter, nowhere else. Kind badges are the only other chroma, and each
kind has one colour that means only that kind.

Every text pairing is checked against WCAG AA by `scripts/contrast.mjs`, which
reads the tokens themselves. A colour change that breaks a pairing fails the
script rather than being noticed later.

## Type and targets

System font stack, 13px body. Controls are visually compact but carry a 44px
target through an invisible overlay, so a narrow panel stays readable without
becoming unclickable.

## The list

One keyed row per item: a 44px thumbnail, a name, a fact line, an author or
permalink line, and two actions. The row itself is the preview trigger because
a separate Open button duplicates the thing next to it. Content-visibility
keeps two thousand rows from being laid out at once.

## What moves

A poster fades in when it is decoded. The sheet slides in as the browser draws
it. Nothing enters on scroll, nothing pulses, nothing plays a loop.

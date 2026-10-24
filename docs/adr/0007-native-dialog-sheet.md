# The sheet is a native dialog

## Status

Accepted

## Context

The panel opens a sheet over its list for a preview, for the settings and for
choosing a rendition. A sheet rather than a centered dialog because the panel is
narrow: a sheet keeps the list behind it, which is the Apple HIG structure the
direction asks for.

The obvious implementation is a div with a scrim, a hand-written focus trap and
a keydown listener for Escape.

## Decision

The sheet is a `<dialog>` element opened with `showModal()`.

## Reasoning

A modal dialog brings the focus trap, the Escape close, the top layer, the
inertness of the page behind it and the restoration of focus with it. Those are
exactly the parts that are easy to get subtly wrong by hand, and a focus trap
that leaks is an accessibility bug rather than a missing feature.

The backdrop is styled with `::backdrop`, which is also where the one blurred
surface in the product lives, so the blur is a declaration rather than a
wrapper element that has to be kept in step with the sheet's own size.

`closedby="any"` gives light dismiss where the browser supports it, with a
fallback that compares the click coordinates against the dialog's box for the
browsers that do not.

## Consequence

The sheet is in the top layer, so it is outside the panel's own stacking
context. Anything that has to sit above it has to leave the panel's context
too, which is worth remembering before adding one.

The native dialog is styled rather than bare, and a rule that sets `display`
on a dialog has to be scoped to the open state, or the sheet is visible while
it is closed.

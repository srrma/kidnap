# Jobs of a dead assembler are failed, not left running

## Status

Accepted

## Context

A stream job spends its life in storage while an assembler host works on it:
the offscreen document on Chromium, the panel page on Firefox. Both hosts can
die with the job unfinished. Closing the panel on Firefox kills its assembler
outright; a browser restart kills the offscreen document; a service worker can
die between enqueueing a direct download and handing it over, and the download
queue only ever advances from an event, so the jobs behind the stall never
start. What the user saw in every one of those cases was the same: a row that
said Downloading forever.

## Decision

The assembler host announces every boot. On the announcement, the background
fails every stream job still queued or fetching that is older than ten
seconds; the age comes from the timestamp inside the job id, so a job the
booting assembler is about to pick up is left alone. At worker start, any tab
with queued direct downloads has its queue started again. And a tab being
cleared keeps a live stream job only where an assembler can outlive the tab.

## Reasoning

A job whose assembler is gone can never report, and a control that says
Downloading when nothing is downloading is a lie the interface cannot take
back. Failing with a reason is truthful and lets the user try again, which
works, because the link usually still does. Resurrection was considered and
rejected: a job cannot be resumed, so a revived job would start from zero
under the same name and quietly double-save.

## Consequence

The ten-second window is a judgment call between failing a live job for a
moment and leaving a dead one hanging for ten seconds; the first self-corrects
with the assembler's next progress report, and the second never did.

/**
 * Pointing at a picture to find it in the list.
 *
 * A long feed is the case the panel is worst at. Five hundred rows are a
 * scroll and a squint, and the person who wants one photograph has no way to
 * say which one without reading filenames. Hovering the thing they want and
 * watching the row light up turns that into a gesture.
 *
 * Two constraints shape this:
 *
 * 1. Nothing happens while the picker is off. A listener on every page that
 *    reports each element the cursor crosses is a message per movement, sent
 *    to a worker that may not even be open. So the panel turns this on, and
 *    the panel is where the person can see what it is doing.
 * 2. A message is sent when the answer changes, not when the mouse moves.
 *    Crossing a page fires mouseover per element boundary, which is already
 *    the right granularity; the last set of URLs is kept so re-entering the
 *    same picture sends nothing.
 */

import { post } from '../bus/protocol';
import { sourcesFor } from './dom';

let listening = false;
let lastKey = '';

function publish(urls: string[]): void {
  const key = urls.join('\n');
  if (key === lastKey) return;
  lastKey = key;
  post('dom:hover', { urls });
  /*
   * The media under the pointer is reported as well, so that the row the
   * panel is about to light up is in the list even when the sweep has not
   * reached that part of the page yet. On a live feed the sweep is always
   * a little behind.
   */
  if (urls.length > 0) {
    post('dom:media', { items: urls.map((url) => ({ url })) });
  }
}

function over(event: Event): void {
  const target = event.target;
  if (!(target instanceof Element)) return;

  /* The nearest media ancestor, so hovering a caption still finds the picture. */
  const element = target.closest('img,video,audio,source,picture');
  if (!element) {
    publish([]);
    return;
  }
  publish(sourcesFor(element));
}

function out(event: Event): void {
  if (event instanceof MouseEvent && event.relatedTarget instanceof Node) return;
  publish([]);
}

/*
 * Named so it can be taken off again. An inline arrow cannot be removed, and
 * the content script lives as long as the page: every scroll afterwards would
 * post a message per frame to a service worker that has no listener for it,
 * and each one resets the idle timer that lets the worker be suspended.
 */
function onScroll(): void {
  publish([]);
}

/*
 * The listener is on the capture phase, because a page's own framework can
 * stop an event from bubbling. A site that does that would otherwise have a
 * picker that never reports anything, and it would look like the extension
 * rather than like the site.
 */
export function startPicker(): void {
  if (listening) return;
  document.addEventListener('mouseover', over, { passive: true, capture: true });
  document.addEventListener('mouseout', out, { passive: true, capture: true });
  window.addEventListener('scroll', onScroll, { passive: true, capture: true });
  listening = true;
}

export function stopPicker(): void {
  if (!listening) return;
  document.removeEventListener('mouseover', over, { capture: true });
  document.removeEventListener('mouseout', out, { capture: true });
  window.removeEventListener('scroll', onScroll, { capture: true });
  listening = false;
  lastKey = '';
}

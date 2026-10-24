/**
 * The sheet primitive.
 *
 * A sheet rather than a centered dialog because the panel is narrow: a sheet
 * keeps the list behind it, which is the Apple HIG structure the direction
 * asks for, and it is the single surface allowed to be translucent.
 *
 * The sheet is a native `<dialog>` opened with `showModal()`. That buys the
 * focus trap, the Escape close, the top layer and the restoration of focus
 * for free, rather than reimplementing them and getting the edge cases wrong.
 */

import { el } from './dom';

export interface SheetOptions {
  title: string;
  body: HTMLElement;
  actions?: HTMLElement[];
  onClose?: () => void;
}

/** Whether the browser knows the `closedby` attribute. */
const supportsClosedBy = (): boolean => 'closedBy' in HTMLDialogElement.prototype;

export function sheet(options: SheetOptions): () => void {
  const closeButton = el(
    'button',
    { class: 'icon-button', type: 'button', 'aria-label': 'Close' },
    ['✕'],
  );

  const dialog = el('dialog', {
    class: 'sheet',
    'aria-label': options.title,
    closedby: 'any',
  });

  dialog.append(
    el('div', { class: 'grabber', 'aria-hidden': 'true' }),
    el('div', { class: 'sheet-head' }, [
      el('h2', { class: 'sheet-title' }, [options.title]),
      el('div', { class: 'spacer' }),
      closeButton,
    ]),
    el('div', { class: 'sheet-body' }, [options.body]),
  );
  if (options.actions) {
    dialog.append(el('div', { class: 'sheet-foot' }, options.actions));
  }

  document.body.append(dialog);

  let closed = false;
  const close = (): void => {
    if (closed) return;
    closed = true;
    if (dialog.open) dialog.close();
  };

  closeButton.addEventListener('click', close);

  /*
   * Light dismiss for the browsers that do not know `closedby="any"`. A click
   * on the backdrop lands on the dialog element itself, so a click that hit a
   * child is not a dismissal. The coordinates are checked as well, because the
   * dialog's own padding is part of the dialog and not of the backdrop.
   */
  if (!supportsClosedBy()) {
    dialog.addEventListener('click', (event) => {
      if (event.target !== dialog) return;
      const box = dialog.getBoundingClientRect();
      const inside =
        box.top <= event.clientY &&
        event.clientY <= box.bottom &&
        box.left <= event.clientX &&
        event.clientX <= box.right;
      if (inside) return;
      close();
    });
  }

  dialog.addEventListener('close', () => {
    closed = true;
    dialog.remove();
    options.onClose?.();
  });

  dialog.showModal();

  return close;
}

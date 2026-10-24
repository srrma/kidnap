/**
 * Small DOM helpers.
 *
 * The panel builds its interface in JavaScript rather than in markup, because
 * the list is driven by data and re-rendered as detection arrives. These
 * helpers keep that readable.
 */

type Handler = (event: never) => unknown;

type Attrs = Record<string, string | number | boolean | undefined | Handler | null>;

/** Event handler props, attached with addEventListener rather than inline. */
const EVENTS = /^on[A-Z]/;

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  children: Array<Node | string> = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (value === undefined || value === false || value === null) continue;
    if (EVENTS.test(name)) {
      node.addEventListener(name.slice(2).toLowerCase(), value as EventListener);
      continue;
    }
    node.setAttribute(name, value === true ? '' : String(value));
  }
  for (const child of children) {
    node.append(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}

export function clear(node: Element): void {
  node.replaceChildren();
}

export function bytes(value: number | undefined): string {
  if (value === undefined || value <= 0) return 'size unknown';
  const units = ['B', 'KB', 'MB', 'GB'];
  let size = value;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit += 1;
  }
  return `${size < 10 && unit > 0 ? size.toFixed(1) : Math.round(size)} ${units[unit]}`;
}

export function duration(seconds: number | undefined): string | undefined {
  if (seconds === undefined || !Number.isFinite(seconds)) return undefined;
  const total = Math.round(seconds);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return m > 0 ? `${m}m ${String(s).padStart(2, '0')}s` : `${s}s`;
}

export function toast(message: string): void {
  const existing = document.querySelector('.toast');
  existing?.remove();
  const node = el('div', { class: 'toast', role: 'status' }, [message]);
  document.body.append(node);
  setTimeout(() => node.remove(), 2600);
}

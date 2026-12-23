type Child = Node | string | null | undefined | false;
type Attrs = Record<string, unknown>;

/** Minimal element builder. Strings become text nodes, never markup. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'class') el.className = String(v);
    else if (k === 'value') (el as HTMLInputElement).value = String(v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  el.append(...children.filter((c): c is Node | string => c !== null && c !== undefined && c !== false));
  return el;
}

const NS = 'http://www.w3.org/2000/svg';
export function svg(tag: string, attrs: Attrs = {}, ...children: (Node | string)[]): SVGElement {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) el.setAttribute(k, String(v));
  el.append(...children);
  return el;
}

/** Group of mutually exclusive buttons. */
export function segmented<T extends string>(label: string, options: [T, string][], value: T, on: (v: T) => void): HTMLElement & { set(v: T): void } {
  const buttons = options.map(([v, text]) => h('button', { type: 'button', 'data-v': v, 'aria-pressed': String(v === value), onclick: () => { el.set(v); on(v); } }, text));
  const el = h('div', { class: 'seg', role: 'group', 'aria-label': label }, ...buttons) as unknown as HTMLElement & { set(v: T): void };
  el.set = (v: T) => buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === v)));
  return el;
}

export const fmt = (v: number, d = 0): string =>
  Number.isFinite(v) ? v.toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d }) : '–';
/** Three significant figures for quantities that span several decades. */
export const sig = (v: number): string => (v === 0 ? '0' : fmt(v, Math.max(0, Math.min(3, 2 - Math.floor(Math.log10(Math.abs(v)))))));

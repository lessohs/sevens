// Tiny DOM helpers. Text always goes in as text, never as HTML.

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '', ...kids: (Node | null)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  for (const k of kids) if (k) e.append(k);
  return e;
}
export function btn(cls: string, text: string, f: () => void, ...kids: Node[]): HTMLButtonElement {
  const b = el('button', cls, '', ...kids);
  b.type = 'button';
  if (text) b.prepend(el('span', 'cx-bt', text));
  b.addEventListener('click', f);
  return b;
}
const NS = 'http://www.w3.org/2000/svg';
export function svg(view: string, cls: string, parts: [string, Record<string, string | number>][]): SVGSVGElement {
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', view);
  s.setAttribute('class', cls);
  s.setAttribute('aria-hidden', 'true');
  for (const [tag, at] of parts) {
    const e = document.createElementNS(NS, tag);
    for (const k of Object.keys(at)) e.setAttribute(k, String(at[k]));
    s.append(e);
  }
  return s;
}
/** Sets text only when it changed (the HUD writes dozens of these a frame). */
export function say(e: HTMLElement, t: string) {
  if (e.textContent !== t) e.textContent = t;
}
export function show(e: HTMLElement | SVGElement, on: boolean) {
  e.classList.toggle('on', on);
}

/** The game's own icons: one path each, drawn on a 24 grid. */
export const ICON: Record<string, string> = {
  gold: 'M12 2l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 15.5 6.6 18.500l1.200-6L3.300 8.300l6.100-.7z',
  lock: 'M7 10V7a5 5 0 0110 0v3h1.500v11h-13V10zm2.500 0h5V7a2.500 2.500 0 00-5 0z',
  skull: 'M12 2c5 0 8.500 3.400 8.500 8 0 2.800-1.200 4.700-3 6v4h-2.700v-2.200h-1.500V20h-2.600v-2.200H9.200V20H6.500v-4c-1.800-1.300-3-3.200-3-6 0-4.600 3.500-8 8.500-8zM8.600 9a2 2 0 100 4 2 2 0 000-4zm6.800 0a2 2 0 100 4 2 2 0 000-4z',
  missile: 'M12 1.500c2 2.300 3 4.900 3 7.800v6l3 3.200v3l-3.700-1.400L13 22.500h-2l-1.300-2.400L6 21.500v-3l3-3.200v-6c0-2.900 1-5.500 3-7.800z',
  bolt: 'M13.500 1.500L4.500 13.500h6l-1.500 9 10-13h-6.500z',
  bubble: 'M12 2a10 10 0 100 20 10 10 0 000-20zm0 2.600a7.400 7.400 0 110 14.800 7.400 7.400 0 010-14.800zM8 9.500a5 5 0 014-2.600v1.900a3.200 3.200 0 00-2.500 1.700z',
  roll: 'M12 4a8 8 0 017.700 10.100l-2.900-.8A5 5 0 0012 7v3L6.500 5.500 12 1zm0 16a8 8 0 01-7.700-10.100l2.900.8A5 5 0 0012 17v-3l5.500 4.500L12 23z',
  boost: 'M3 5l7 7-7 7V5zm8 0l7 7-7 7v-4.500l2.500-2.500L11 9.500z',
  pause: 'M6 4h4v16H6zm8 0h4v16h-4z',
  sparrows: 'M12 3l2 7 9 3-9 1.500L12 21l-2-6.500L1 13l9-3z',
  hush: 'M12 3a9 9 0 100 18 9 9 0 000-18zm0 3a6 6 0 110 12 6 6 0 010-12zm0 3.500a2.500 2.500 0 100 5 2.500 2.500 0 000-5z',
  daybreak: 'M10 0h4v11l5-5 2 2-5 5h7v3H1v-3h7L3 8l2-2 5 5zM4 19h16v3H4z',
  over: 'M12 1l3 7.500L23 12l-8 3.500L12 23l-3-7.500L1 12l8-3.500z',
};
export function icon(name: keyof typeof ICON | string, cls = 'cx-i'): SVGSVGElement {
  return svg('0 0 24 24', cls, [['path', { d: ICON[name] ?? ICON.bolt }]]);
}

import type { Asset } from '../state/store';

const svg = (w: number, h: number, body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w * 4}" height="${h * 4}" viewBox="0 0 ${w} ${h}">${body}</svg>`;
const enc = (s: string) => new TextEncoder().encode(s);

/** Ready-made picture props (transparent SVG) that can be placed in the scene like models. */
export const BUILTIN_PICTURES: { id: string; name: string; svg: string }[] = [
  { id: 'builtin_arrow', name: 'Arrow.svg', svg: svg(200, 60, '<path d="M8 22h132V6l52 24-52 24V38H8z" fill="#ffb000" stroke="#7a5200" stroke-width="3" stroke-linejoin="round"/>') },
  { id: 'builtin_arrow_double', name: 'Double-headed arrow.svg', svg: svg(200, 60, '<path d="M6 30l46-24v16h96V6l46 24-46 24V38H52v16z" fill="#ffb000" stroke="#7a5200" stroke-width="3" stroke-linejoin="round"/>') },
];

export const builtinAsset = (b: (typeof BUILTIN_PICTURES)[number]): Asset => ({ id: b.id, name: b.name, kind: 'image', files: [{ name: b.name, data: enc(b.svg) }] });

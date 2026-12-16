/** Procedural skin for the cheek: mottled colour, pores, fine creases and a matching bump map. */
import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from 'three';

const rng = (seed: number) => () => {
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

export function skinMaps(seed: number, size = 1024) {
  const r = rng(seed);
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = size; return [c, c.getContext('2d')!] as const; };
  const [col, g] = mk(), [bump, b] = mk();
  g.fillStyle = '#d99b77'; g.fillRect(0, 0, size, size);
  b.fillStyle = '#808080'; b.fillRect(0, 0, size, size);
  // Wrap-around helper so the tile has no seams.
  const wrap = (x: number, y: number, rad: number, draw: (x: number, y: number) => void) => {
    for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) if (x + ox > -rad && x + ox < size + rad && y + oy > -rad && y + oy < size + rad) draw(x + ox, y + oy);
  };
  for (let i = 0; i < 420; i++) {
    const x = r() * size, y = r() * size, rad = 25 + r() * 120, warm = r() < 0.5;
    wrap(x, y, rad, (px, py) => {
      const gr = g.createRadialGradient(px, py, 0, px, py, rad);
      gr.addColorStop(0, warm ? 'rgba(196,92,76,0.07)' : 'rgba(255,214,176,0.07)');
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(px - rad, py - rad, rad * 2, rad * 2);
    });
  }
  // Fine creases, like the micro-relief of real skin: crossing diagonal grooves.
  b.lineCap = 'round';
  for (let i = 0; i < 360; i++) {
    const x = r() * size, y = r() * size, len = 14 + r() * 36, a = r() * 6.28;
    b.strokeStyle = `rgba(30,30,30,${0.12 + r() * 0.2})`; b.lineWidth = 1 + r() * 1.5;
    wrap(x, y, len, (px, py) => { b.beginPath(); b.moveTo(px, py); b.lineTo(px + Math.cos(a) * len, py + Math.sin(a) * len); b.stroke(); });
    g.strokeStyle = 'rgba(130,60,44,0.06)'; g.lineWidth = 1.2;
    wrap(x, y, len, (px, py) => { g.beginPath(); g.moveTo(px, py); g.lineTo(px + Math.cos(a) * len, py + Math.sin(a) * len); g.stroke(); });
  }
  // Pores.
  for (let i = 0; i < 5200; i++) {
    const x = r() * size, y = r() * size, rad = 0.8 + r() * 1.3;
    wrap(x, y, rad, (px, py) => {
      g.fillStyle = 'rgba(120,56,40,0.22)'; g.beginPath(); g.arc(px, py, rad, 0, 7); g.fill();
      b.fillStyle = 'rgba(0,0,0,0.55)'; b.beginPath(); b.arc(px, py, rad, 0, 7); b.fill();
    });
  }
  // Tiny pale vellus hairs.
  for (let i = 0; i < 40; i++) {
    const x = r() * size, y = r() * size, a = r() * 6.28, len = 14 + r() * 24;
    g.strokeStyle = 'rgba(245,225,200,0.35)'; g.lineWidth = 0.8;
    wrap(x, y, len, (px, py) => { g.beginPath(); g.moveTo(px, py); g.quadraticCurveTo(px + Math.cos(a) * len * 0.5, py + Math.sin(a) * len * 0.5 + 3, px + Math.cos(a) * len, py + Math.sin(a) * len); g.stroke(); });
  }
  const tex = (c: HTMLCanvasElement, colour: boolean) => {
    const t = new CanvasTexture(c);
    t.wrapS = t.wrapT = RepeatWrapping; t.repeat.set(4, 4); t.anisotropy = 8;
    if (colour) t.colorSpace = SRGBColorSpace;
    return t;
  };
  return { map: tex(col, true), bump: tex(bump, false) };
}

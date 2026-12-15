/** Canvas-painted textures for the study: wood, plaster, parchment, maps and pinned drawings. */
import { CanvasTexture, LinearMipmapLinearFilter, RepeatWrapping, SRGBColorSpace } from 'three';

export const rng = (seed: number) => () => {
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

export function paint(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')!];
}

export function texture(c: HTMLCanvasElement, repeat?: [number, number], colour = true) {
  const t = new CanvasTexture(c);
  if (colour) t.colorSpace = SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = RepeatWrapping; t.repeat.set(...repeat); }
  t.anisotropy = 8;
  t.minFilter = LinearMipmapLinearFilter;
  return t;
}

export function wood(base: string, dark: string, light: string, seed: number, w = 1024, h = 1024, planks = 1) {
  const r = rng(seed);
  const [c, g] = paint(w, h);
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  const ph = h / planks;
  for (let p = 0; p < planks; p++) {
    g.save();
    g.beginPath(); g.rect(0, p * ph, w, ph); g.clip();
    g.fillStyle = r() < 0.5 ? dark : light; g.globalAlpha = 0.12 + r() * 0.2; g.fillRect(0, p * ph, w, ph);
    g.globalAlpha = 1;
    const lines = Math.floor(70 * (ph / 256 + 0.5));
    for (let i = 0; i < lines; i++) {
      const y = p * ph + r() * ph, amp = 1 + r() * 6, f = 0.004 + r() * 0.012, ph0 = r() * 6;
      g.strokeStyle = r() < 0.6 ? dark : light;
      g.globalAlpha = 0.05 + r() * 0.16;
      g.lineWidth = 0.6 + r() * 2.2;
      g.beginPath();
      for (let x = 0; x <= w; x += 8) {
        const yy = y + Math.sin(x * f + ph0) * amp + Math.sin(x * f * 3.1 + ph0 * 2) * amp * 0.3;
        x ? g.lineTo(x, yy) : g.moveTo(x, yy);
      }
      g.stroke();
    }
    g.restore();
    g.globalAlpha = 1;
    if (planks > 1) { g.fillStyle = 'rgba(10,6,3,0.75)'; g.fillRect(0, p * ph, w, 2); g.fillRect(Math.floor(r() * w), p * ph, 2, ph); }
  }
  g.globalAlpha = 1;
  return c;
}

export function plaster(base: string, seed: number, w = 1024, h = 1024) {
  const r = rng(seed);
  const [c, g] = paint(w, h);
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 260; i++) {
    const x = r() * w, y = r() * h, rad = 30 + r() * 160;
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    const dark = r() < 0.5;
    gr.addColorStop(0, dark ? 'rgba(20,24,18,0.06)' : 'rgba(255,255,240,0.06)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  for (let i = 0; i < 5000; i++) {
    g.fillStyle = r() < 0.5 ? 'rgba(0,0,0,0.04)' : 'rgba(255,255,255,0.04)';
    g.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 2);
  }
  return c;
}

export function parchment(w: number, h: number, seed: number, tone = '#e6d3a3') {
  const r = rng(seed);
  const [c, g] = paint(w, h);
  g.fillStyle = tone; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 180; i++) {
    const x = r() * w, y = r() * h, rad = 20 + r() * Math.max(w, h) * 0.18;
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    gr.addColorStop(0, r() < 0.5 ? 'rgba(120,80,30,0.07)' : 'rgba(255,245,210,0.08)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  for (let i = 0; i < w * h / 700; i++) {
    g.fillStyle = `rgba(90,60,20,${r() * 0.07})`;
    g.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 2);
  }
  // Darkened, stained edges.
  const edge = Math.min(w, h) * 0.16;
  for (const [x0, y0, x1, y1, rw, rh] of [[0, 0, edge, 0, edge, h], [w, 0, w - edge, 0, edge, h], [0, 0, 0, edge, w, edge], [0, h, 0, h - edge, w, edge]] as const) {
    const gr = g.createLinearGradient(x0, y0, x1, y1);
    gr.addColorStop(0, 'rgba(110,70,25,0.45)'); gr.addColorStop(1, 'rgba(110,70,25,0)');
    g.fillStyle = gr; g.fillRect(x0 === w ? w - rw : x0, y0 === h ? h - rh : y0, rw, rh);
  }
  return [c, g, r] as const;
}

const INK = '#2a1a0e';

/** Lines of cursive scribble, used for the old pages of notes. */
export function scribble(g: CanvasRenderingContext2D, x: number, y: number, len: number, r: () => number, size = 9) {
  g.strokeStyle = INK; g.lineWidth = 1.6; g.lineCap = 'round'; g.lineJoin = 'round';
  let cx = x;
  while (cx < x + len) {
    const word = 18 + r() * 60;
    g.beginPath();
    g.moveTo(cx, y);
    for (let k = 0; k < word; k += 2.2) {
      g.lineTo(cx + k + Math.cos(k * 0.9) * size * 0.45, y + Math.sin(k * 0.9) * size * 0.45 - (r() < 0.14 ? size * 0.9 : 0) * 0.5);
    }
    g.stroke();
    cx += word + 10 + r() * 8;
  }
}

export function ant(g: CanvasRenderingContext2D, x: number, y: number, s: number, angle: number, colour = '#2a1a0e') {
  g.save(); g.translate(x, y); g.rotate(angle); g.scale(s, s);
  g.strokeStyle = colour; g.fillStyle = colour; g.lineWidth = 0.09; g.lineCap = 'round';
  for (const k of [-1, 1]) {
    for (const [ox, a] of [[-0.25, -0.6], [0, 0], [0.25, 0.6]] as const) {
      g.beginPath(); g.moveTo(ox, 0);
      g.lineTo(ox + a * 0.5, k * 0.7); g.lineTo(ox + a * 0.9 + 0.1, k * 1.25); g.stroke();
    }
    g.beginPath(); g.moveTo(0.78, k * 0.12); g.lineTo(1.2, k * 0.4); g.lineTo(1.5, k * 0.25); g.stroke();
  }
  for (const [cx, rx, ry] of [[-0.9, 0.62, 0.42], [0, 0.34, 0.26], [0.62, 0.28, 0.24]] as const) {
    g.beginPath(); g.ellipse(cx, 0, rx, ry, 0, 0, 7); g.fill();
  }
  g.restore();
}

const redInk = '#8c1c14';

function arrow(g: CanvasRenderingContext2D, pts: [number, number][], width = 9, colour = redInk) {
  g.strokeStyle = colour; g.fillStyle = colour; g.lineWidth = width; g.lineCap = 'round'; g.lineJoin = 'round';
  g.beginPath(); g.moveTo(...pts[0]);
  for (let i = 1; i < pts.length - 1; i++) g.quadraticCurveTo(...pts[i], (pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2);
  const a = pts[pts.length - 2], b = pts[pts.length - 1];
  g.lineTo(...b); g.stroke();
  const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
  g.beginPath();
  g.moveTo(b[0] + Math.cos(ang) * width * 1.2, b[1] + Math.sin(ang) * width * 1.2);
  g.lineTo(b[0] + Math.cos(ang + 2.5) * width * 3, b[1] + Math.sin(ang + 2.5) * width * 3);
  g.lineTo(b[0] + Math.cos(ang - 2.5) * width * 3, b[1] + Math.sin(ang - 2.5) * width * 3);
  g.fill();
}

const cross = (g: CanvasRenderingContext2D, x: number, y: number, s: number, w = 14) => {
  g.strokeStyle = redInk; g.lineWidth = w; g.lineCap = 'round';
  g.beginPath(); g.moveTo(x - s, y - s); g.lineTo(x + s, y + s); g.moveTo(x + s, y - s); g.lineTo(x - s, y + s); g.stroke();
};

/** Large campaign map of Europe with red thrusts converging on an anthill. */
export function europeMap(seed: number) {
  const W = 1500, H = 1050;
  const [c, g, r] = parchment(W, H, seed, '#e3cf9c');
  g.fillStyle = 'rgba(88,120,130,0.20)'; g.fillRect(40, 40, W - 80, H - 80);
  g.strokeStyle = 'rgba(60,90,100,0.35)'; g.lineWidth = 1.4;
  for (let y = 56; y < H - 40; y += 9) { g.beginPath(); for (let x = 40; x < W - 40; x += 14) g.lineTo(x, y + Math.sin(x * 0.05 + y) * 2); g.stroke(); }
  const land = (pts: number[][]) => {
    g.beginPath();
    const p = pts.map(([x, y]) => [x * W, y * H]);
    g.moveTo((p[0][0] + p[p.length - 1][0]) / 2, (p[0][1] + p[p.length - 1][1]) / 2);
    for (let i = 0; i < p.length; i++) { const n = p[(i + 1) % p.length]; g.quadraticCurveTo(p[i][0], p[i][1], (p[i][0] + n[0]) / 2, (p[i][1] + n[1]) / 2); }
    g.closePath();
    g.fillStyle = '#d7bd7f'; g.fill();
    g.strokeStyle = '#4a3418'; g.lineWidth = 3.5; g.stroke();
  };
  land([[0.16, 0.62], [0.12, 0.74], [0.2, 0.84], [0.32, 0.82], [0.36, 0.7], [0.3, 0.6], [0.22, 0.56]]); // Iberia
  land([[0.3, 0.58], [0.26, 0.45], [0.33, 0.4], [0.4, 0.3], [0.5, 0.28], [0.58, 0.26], [0.7, 0.2], [0.92, 0.16], [0.95, 0.5], [0.88, 0.72], [0.74, 0.62], [0.66, 0.66], [0.6, 0.62], [0.58, 0.54], [0.5, 0.58], [0.44, 0.6], [0.38, 0.62]]);
  land([[0.46, 0.62], [0.5, 0.68], [0.55, 0.78], [0.6, 0.9], [0.55, 0.92], [0.5, 0.8], [0.44, 0.7]]); // Italy
  land([[0.58, 0.68], [0.64, 0.72], [0.7, 0.82], [0.66, 0.9], [0.6, 0.8]]); // Balkans / Greece
  land([[0.52, 0.2], [0.56, 0.1], [0.62, 0.02], [0.7, 0.05], [0.64, 0.14], [0.58, 0.22]]); // Scandinavia
  land([[0.22, 0.44], [0.24, 0.34], [0.3, 0.28], [0.3, 0.38]]); // Britain
  land([[0.14, 0.36], [0.17, 0.32], [0.19, 0.38]]); // Ireland
  // Rivers, borders, hatched mountains.
  g.strokeStyle = 'rgba(60,100,120,0.8)'; g.lineWidth = 2.5;
  for (const line of [[[0.42, 0.38], [0.5, 0.42], [0.58, 0.5]], [[0.32, 0.5], [0.4, 0.46], [0.46, 0.44]], [[0.7, 0.3], [0.66, 0.44], [0.7, 0.62]]]) {
    g.beginPath(); line.forEach(([x, y], i) => (i ? g.lineTo(x * W, y * H) : g.moveTo(x * W, y * H))); g.stroke();
  }
  g.strokeStyle = '#4a3418'; g.lineWidth = 1.6;
  for (let i = 0; i < 60; i++) { const x = (0.42 + i * 0.004) * W, y = (0.54 + Math.sin(i) * 0.015) * H; g.beginPath(); g.moveTo(x - 8, y + 6); g.lineTo(x, y - 6); g.lineTo(x + 8, y + 6); g.stroke(); }
  // Campaign marks.
  g.setLineDash([12, 9]); g.strokeStyle = '#2a1a0e'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(0.36 * W, 0.46 * H); g.quadraticCurveTo(0.5 * W, 0.4 * H, 0.66 * W, 0.34 * H); g.stroke(); g.setLineDash([]);
  const hill = [0.74 * W, 0.4 * H] as const;
  arrow(g, [[0.3 * W, 0.44 * H], [0.5 * W, 0.28 * H], hill as unknown as [number, number]]);
  arrow(g, [[0.34 * W, 0.74 * H], [0.55 * W, 0.62 * H], [hill[0] - 20, hill[1] + 30]]);
  arrow(g, [[0.9 * W, 0.84 * H], [0.86 * W, 0.6 * H], [hill[0] + 30, hill[1] + 24]]);
  arrow(g, [[0.6 * W, 0.08 * H], [0.7 * W, 0.2 * H], [hill[0] + 6, hill[1] - 36]]);
  for (let i = 0; i < 26; i++) ant(g, hill[0] + (r() - 0.5) * 120, hill[1] + (r() - 0.5) * 90, 6 + r() * 3, r() * 6.3);
  g.strokeStyle = redInk; g.lineWidth = 6; g.beginPath(); g.ellipse(hill[0], hill[1], 88, 66, 0, 0, 7); g.stroke();
  cross(g, hill[0], hill[1], 32, 12);
  g.fillStyle = '#3a2410'; g.textAlign = 'center';
  g.font = 'italic 700 52px Georgia, "DejaVu Serif", serif'; g.fillText('EUROPE', 0.4 * W, 0.12 * H);
  g.font = 'italic 34px Georgia, "DejaVu Serif", serif';
  for (const [t, x, y] of [['FRANCE', 0.38, 0.5], ['ESPAGNE', 0.22, 0.7], ['ITALIE', 0.55, 0.7], ['AUTRICHE', 0.55, 0.45], ['RUSSIE', 0.8, 0.24]] as const) g.fillText(t, x * W, y * H);
  g.fillStyle = redInk; g.font = 'italic 700 38px Georgia, "DejaVu Serif", serif';
  g.fillText('FOURMILIÈRE', hill[0] + 10, hill[1] + 110);
  g.font = 'italic 700 30px Georgia, "DejaVu Serif", serif';
  g.fillText('À DÉTRUIRE!', hill[0] + 10, hill[1] + 150);
  // Compass rose.
  g.save(); g.translate(0.1 * W, 0.2 * H); g.strokeStyle = '#3a2410'; g.fillStyle = '#3a2410'; g.lineWidth = 2;
  for (let k = 0; k < 8; k++) { g.rotate(Math.PI / 4); g.beginPath(); g.moveTo(0, 0); g.lineTo(9, -30); g.lineTo(0, k % 2 ? -50 : -80); g.lineTo(-9, -30); g.closePath(); k % 2 ? g.stroke() : g.fill(); }
  g.restore();
  g.strokeStyle = '#3a2410'; g.lineWidth = 6; g.strokeRect(30, 30, W - 60, H - 60); g.lineWidth = 2; g.strokeRect(42, 42, W - 84, H - 84);
  return c;
}

/** Battle plan: blocks of infantry facing a black swarm. */
export function battlePlan(seed: number) {
  const W = 900, H = 1200;
  const [c, g, r] = parchment(W, H, seed, '#ead9ae');
  g.strokeStyle = 'rgba(90,60,25,0.3)'; g.lineWidth = 1;
  for (let x = 60; x < W; x += 60) { g.beginPath(); g.moveTo(x, 60); g.lineTo(x, H - 60); g.stroke(); }
  for (let y = 60; y < H; y += 60) { g.beginPath(); g.moveTo(60, y); g.lineTo(W - 60, y); g.stroke(); }
  g.fillStyle = '#2a1a0e'; g.textAlign = 'center';
  g.font = 'italic 700 46px Georgia, "DejaVu Serif", serif'; g.fillText('DISPOSITION DES TROUPES', W / 2, 100);
  g.fillStyle = '#1f3a7a';
  for (let row = 0; row < 3; row++) for (let i = 0; i < 6; i++) g.fillRect(110 + i * 115, 880 + row * 70, 90, 38);
  g.font = 'italic 24px Georgia, "DejaVu Serif", serif'; g.fillStyle = '#1f3a7a'; g.fillText('100 fusiliers  +  Garde', W / 2, 1130);
  for (let i = 0; i < 520; i++) ant(g, 120 + r() * 660, 190 + r() * 260, 5.5, r() * 6.3);
  g.fillStyle = '#2a1a0e'; g.font = 'italic 30px Georgia, "DejaVu Serif", serif'; g.fillText('? ? ?   10 000   ? ? ?', W / 2, 520);
  for (const x of [220, 450, 680]) arrow(g, [[x, 850], [x + (450 - x) * 0.2, 700], [x + (450 - x) * 0.1, 560]], 8);
  cross(g, 450, 330, 120, 18);
  g.save(); g.translate(750, 640); g.rotate(-0.2); g.fillStyle = redInk; g.font = 'italic 700 40px Georgia, "DejaVu Serif", serif'; g.fillText('FEU!', 0, 0); g.restore();
  return c;
}

/** An anatomical ant drawing with a big red cross and angry notes. */
export function antSketch(seed: number) {
  const W = 760, H = 1000;
  const [c, g] = parchment(W, H, seed, '#efe0b8');
  ant(g, W / 2, 380, 150, -0.3);
  g.fillStyle = '#2a1a0e'; g.textAlign = 'center';
  g.font = 'italic 700 50px Georgia, "DejaVu Serif", serif'; g.fillText('LA FOURMI', W / 2, 110);
  g.font = 'italic 28px Georgia, "DejaVu Serif", serif';
  g.fillText('ennemi de la Grande Armée', W / 2, 160);
  g.strokeStyle = '#2a1a0e'; g.lineWidth = 2;
  for (const [x, y, t] of [[200, 560, 'mandibules'], [560, 600, 'abdomen'], [180, 240, 'antennes']] as const) {
    g.beginPath(); g.moveTo(x, y); g.lineTo(W / 2 + (x < W / 2 ? -80 : 90), 380); g.stroke();
    g.fillText(t, x, y + (y > 400 ? 34 : -12));
  }
  cross(g, W / 2, 400, 280, 26);
  g.fillStyle = redInk; g.font = 'italic 700 78px Georgia, "DejaVu Serif", serif'; g.save(); g.translate(W / 2, 880); g.rotate(-0.06); g.fillText('À MORT !', 0, 0); g.restore();
  return c;
}

/** Tally of ants to be destroyed. */
export function tally(seed: number) {
  const W = 640, H = 820;
  const [c, g, r] = parchment(W, H, seed, '#e8d8ae');
  g.fillStyle = '#2a1a0e'; g.textAlign = 'center';
  g.font = 'italic 700 44px Georgia, "DejaVu Serif", serif'; g.fillText('ENNEMIS', W / 2, 90);
  g.strokeStyle = '#2a1a0e'; g.lineWidth = 4; g.lineCap = 'round';
  for (let row = 0; row < 8; row++) for (let k = 0; k < 4; k++) {
    const x = 70 + k * 140, y = 150 + row * 78;
    for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(x + i * 20 + r() * 2, y); g.lineTo(x + i * 20 + r() * 3, y + 56); g.stroke(); }
    g.beginPath(); g.moveTo(x - 8, y + 44); g.lineTo(x + 78, y + 6); g.stroke();
  }
  g.fillStyle = redInk; g.font = 'italic 700 64px Georgia, "DejaVu Serif", serif'; g.fillText('10 000', W / 2, 780);
  return c;
}

/** Old page of handwriting for the desk, drawn by the engine as the quill moves. */
export function paperBase(seed: number, w: number, h: number) {
  const [c, g, r] = parchment(w, h, seed, '#efe3c2');
  // A faint fold and a ring stain.
  g.strokeStyle = 'rgba(110,80,40,0.12)'; g.lineWidth = 3; g.beginPath(); g.moveTo(0, h * 0.5); g.lineTo(w, h * 0.5 + 6); g.stroke();
  const gr = g.createRadialGradient(w * 0.8, h * 0.82, 40, w * 0.8, h * 0.82, 70);
  gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.9, 'rgba(110,70,20,0.18)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(w * 0.6, h * 0.65, w * 0.4, h * 0.35);
  return [c, g, r] as const;
}

export function rug(seed: number) {
  const W = 1024, H = 1400;
  const r = rng(seed);
  const [c, g] = paint(W, H);
  g.fillStyle = '#6e1f1c'; g.fillRect(0, 0, W, H);
  const border = (inset: number, colour: string, wd: number) => { g.strokeStyle = colour; g.lineWidth = wd; g.strokeRect(inset, inset, W - inset * 2, H - inset * 2); };
  border(30, '#d6b571', 14); border(110, '#d6b571', 6); border(130, '#1c2c46', 40); border(200, '#d6b571', 6);
  g.fillStyle = '#7e2a24'; g.fillRect(205, 205, W - 410, H - 410);
  g.strokeStyle = '#d6b571'; g.fillStyle = '#d6b571'; g.lineWidth = 5;
  for (let i = 0; i < 8; i++) {
    const y = 330 + i * 105;
    for (const x of [W / 2 - 150, W / 2, W / 2 + 150]) { g.beginPath(); g.moveTo(x, y - 40); g.lineTo(x + 40, y); g.lineTo(x, y + 40); g.lineTo(x - 40, y); g.closePath(); i % 2 ? g.fill() : g.stroke(); }
  }
  g.beginPath(); g.ellipse(W / 2, H / 2, 210, 360, 0, 0, 7); g.strokeStyle = '#1c2c46'; g.lineWidth = 16; g.stroke();
  for (let i = 0; i < 40000; i++) { g.fillStyle = r() < 0.5 ? 'rgba(0,0,0,0.05)' : 'rgba(255,230,200,0.045)'; g.fillRect(r() * W, r() * H, 2, 2); }
  for (let x = 14; x < W; x += 12) { g.fillStyle = '#d9c9a2'; g.fillRect(x, 0, 6, 14); g.fillRect(x, H - 14, 6, 14); }
  return c;
}

export function featherTexture() {
  const [c, g] = paint(128, 512);
  g.clearRect(0, 0, 128, 512);
  g.strokeStyle = 'rgba(245,240,226,1)'; g.lineWidth = 1.5;
  for (let y = 0; y < 512; y += 3) {
    g.globalAlpha = 0.85 + 0.15 * Math.sin(y);
    g.beginPath(); g.moveTo(64, y); g.lineTo(0, y - 18); g.moveTo(64, y); g.lineTo(128, y - 18); g.stroke();
  }
  g.globalAlpha = 1;
  g.strokeStyle = '#d9d0b8'; g.lineWidth = 5; g.beginPath(); g.moveTo(64, 0); g.lineTo(64, 512); g.stroke();
  return c;
}

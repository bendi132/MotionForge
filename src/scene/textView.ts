import { CanvasTexture, Group, PerspectiveCamera, Sprite, SpriteMaterial, Vector3 } from 'three';
import type { TextItem } from '../core/types';

/** Fonts offered in the Text panel. They are the usual system fonts, so they look the same in the app and in exports. */
export const TEXT_FONTS: readonly (readonly [string, string])[] = [
  ['Arial', 'Arial (clean sans)'],
  ['Verdana', 'Verdana (wide sans)'],
  ['Trebuchet MS', 'Trebuchet (humanist)'],
  ['Georgia', 'Georgia (serif)'],
  ['Times New Roman', 'Times New Roman (classic serif)'],
  ['Courier New', 'Courier New (typewriter)'],
  ['Impact', 'Impact (poster)'],
];

/** Canvas font size in pixels. Sprites are scaled from it, so the texture stays sharp. */
const FONT_PX = 128;
const DISTANCE = 4;
const MARGIN = 0.05;

interface Item {
  id: string;
  sig: string;
  spec: TextItem;
  canvas: HTMLCanvasElement;
  tex: CanvasTexture;
  mat: SpriteMaterial;
  sprite: Sprite;
  w: number;
  h: number;
}

/** Draws text lines on screen. Each sprite sits in front of the camera, so it looks the same in the viewport and in the video. */
export class TextView {
  readonly root = new Group();
  private items: Item[] = [];
  private fwd = new Vector3();
  private right = new Vector3();
  private up = new Vector3();
  private tmp = new Vector3();

  constructor() {
    this.root.renderOrder = 999;
  }

  sync(texts: TextItem[]) {
    const ids = new Set(texts.map((t) => t.id));
    this.items = this.items.filter((it) => {
      if (ids.has(it.id)) return true;
      this.root.remove(it.sprite);
      it.tex.dispose();
      it.mat.dispose();
      return false;
    });
    for (const spec of texts) {
      const sig = [spec.text, spec.font, spec.color, spec.bold, !!spec.italic].join('\u0001');
      let it = this.items.find((x) => x.id === spec.id);
      if (!it) {
        const canvas = document.createElement('canvas');
        const tex = new CanvasTexture(canvas);
        const mat = new SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
        const sprite = new Sprite(mat);
        sprite.renderOrder = 999;
        this.root.add(sprite);
        it = { id: spec.id, sig: '', spec, canvas, tex, mat, sprite, w: 1, h: 1 };
        this.items.push(it);
      }
      it.spec = spec;
      if (it.sig !== sig) {
        it.sig = sig;
        this.paint(it);
      }
    }
  }

  private paint(it: Item) {
    const { text, font, color, bold, italic } = it.spec;
    const style = `${italic ? 'italic ' : ''}${bold ? 'bold ' : ''}`;
    const ctx = it.canvas.getContext('2d')!;
    const family = `"${font}", Arial, sans-serif`;
    ctx.font = `${style}${FONT_PX}px ${family}`;
    const lines = (text || ' ').split('\n');
    const lh = FONT_PX * 1.25;
    const pad = FONT_PX * 0.2;
    const w = Math.ceil(Math.max(...lines.map((l) => ctx.measureText(l).width)) + pad * 2);
    const h = Math.ceil(lh * lines.length + pad * 2);
    it.canvas.width = w;
    it.canvas.height = h;
    const c = it.canvas.getContext('2d')!;
    c.font = `${style}${FONT_PX}px ${family}`;
    c.fillStyle = color;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    lines.forEach((l, i) => c.fillText(l, w / 2, pad + lh * (i + 0.5)));
    it.tex.needsUpdate = true;
    it.w = w;
    it.h = h;
  }

  /** Places every line for this time and camera. Call after the camera has moved. */
  place(camera: PerspectiveCamera, time: number) {
    camera.getWorldDirection(this.fwd);
    this.right.crossVectors(this.fwd, camera.up).normalize();
    this.up.crossVectors(this.right, this.fwd).normalize();
    const H = 2 * DISTANCE * Math.tan((camera.fov * Math.PI) / 360);
    const W = H * camera.aspect;
    for (const it of this.items) {
      const t = it.spec;
      const a = alpha(t, time);
      it.sprite.visible = a > 0.001;
      it.mat.opacity = a;
      if (!it.sprite.visible) continue;
      const k = ((H * t.size) / 100) / FONT_PX;
      const sw = it.w * k, sh = it.h * k;
      const cx = t.x === 'left' ? -W / 2 + sw / 2 + W * MARGIN : t.x === 'right' ? W / 2 - sw / 2 - W * MARGIN : 0;
      const cy = t.y === 'top' ? H / 2 - sh / 2 - H * MARGIN : t.y === 'bottom' ? -H / 2 + sh / 2 + H * MARGIN : 0;
      const cx2 = cx + ((t.ox ?? 0) / 100) * H, cy2 = cy + ((t.oy ?? 0) / 100) * H;
      this.tmp.copy(camera.position).addScaledVector(this.fwd, DISTANCE).addScaledVector(this.right, cx2).addScaledVector(this.up, cy2);
      it.sprite.position.copy(this.tmp);
      it.sprite.scale.set(sw, sh, 1);
    }
  }
}

/** 0 before the line starts and after it ends, fading in and out over `fade` seconds. */
export function alpha(t: TextItem, time: number): number {
  const s = t.start, e = t.start + t.duration;
  if (time < s || time > e) return 0;
  const f = Math.max(0, t.fade);
  const fi = f > 0 ? Math.min(1, (time - s) / f) : 1;
  const fo = f > 0 ? Math.min(1, (e - time) / f) : 1;
  return Math.min(fi, fo);
}

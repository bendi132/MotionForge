/** The map-like explanation: two arrows closing around the army and the head count of every colony. */
import {
  BufferGeometry, CanvasTexture, DoubleSide, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, Sprite,
  SpriteMaterial, SRGBColorSpace,
} from 'three';
import { NESTS } from './terrain';
import { smooth } from './soldiers';

/** Ring around the army and Napoleon (centre z, half widths). */
const RING = { z: 1, rx: 4.6, rz: 5.8 };
const STEPS = 90;
const HEIGHT = 2.1;

export function makeOverlay(ants: number) {
  const group = new Group();
  const material = new MeshBasicMaterial({ color: '#ffd23c', side: DoubleSide, transparent: true, depthTest: false, depthWrite: false, toneMapped: false });
  const at = (a: number, offset: number) => [Math.cos(a) * (RING.rx + offset), HEIGHT, RING.z + Math.sin(a) * (RING.rz + offset)];
  const arrows = [0, 1].map((k) => {
    const from = Math.PI / 2 + k * Math.PI + 0.08, sweep = Math.PI - 0.34;
    const position: number[] = [];
    for (let i = 0; i < STEPS; i++) {
      const a = from + (sweep * i) / STEPS, b = from + (sweep * (i + 1)) / STEPS;
      position.push(...at(a, -0.14), ...at(a, 0.14), ...at(b, 0.14), ...at(a, -0.14), ...at(b, 0.14), ...at(b, -0.14));
    }
    const shaft = new BufferGeometry();
    shaft.setAttribute('position', new Float32BufferAttribute(position, 3));
    const head = new BufferGeometry();
    head.setAttribute('position', new Float32BufferAttribute(new Float32Array(9), 3));
    const meshes = [new Mesh(shaft, material), new Mesh(head, material)];
    meshes.forEach((m) => {
      m.frustumCulled = false;
      m.renderOrder = 10;
      m.userData.noDepth = true;
      group.add(m);
    });
    return { shaft, head, from, sweep, meshes };
  });

  const labels = NESTS.map((n) => {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 200;
    const c = canvas.getContext('2d')!;
    c.fillStyle = 'rgba(20,12,6,0.82)';
    c.beginPath();
    c.roundRect(4, 4, 504, 192, 36);
    c.fill();
    c.textAlign = 'center';
    c.fillStyle = '#ffd23c';
    c.font = 'bold 92px Georgia, serif';
    c.fillText(Math.round(ants * n.share).toLocaleString('hu-HU', { useGrouping: 'always' } as unknown as Intl.NumberFormatOptions), 256, 100);
    c.fillStyle = '#ffffff';
    c.font = '54px Georgia, serif';
    c.fillText('dolgozó', 256, 170);
    const map = new CanvasTexture(canvas);
    map.colorSpace = SRGBColorSpace;
    const sprite = new Sprite(new SpriteMaterial({ map, depthTest: false, depthWrite: false, transparent: true, toneMapped: false }));
    sprite.position.set(n.x, HEIGHT, n.z + (n.z > 0 ? 1.15 : -1.15));
    sprite.scale.set(2.7, 1.06, 1);
    sprite.renderOrder = 11;
    sprite.userData.noDepth = true;
    group.add(sprite);
    return sprite;
  });

  return {
    group,
    update(t: number) {
      const fade = 1 - smooth(8.8, 9.3, t);
      material.opacity = fade;
      const u = smooth(6.1, 7.4, t);
      for (const a of arrows) {
        const visible = u > 0 && fade > 0;
        a.meshes.forEach((m) => (m.visible = visible));
        a.shaft.setDrawRange(0, Math.max(1, Math.round(u * STEPS)) * 6);
        const end = a.from + a.sweep * u;
        const p = a.head.getAttribute('position');
        [at(end, -0.45), at(end, 0.45), at(end + 0.19, 0)].forEach((v, i) => p.setXYZ(i, v[0], v[1], v[2]));
        p.needsUpdate = true;
      }
      labels.forEach((s, i) => {
        const show = smooth(6.8 + i * 0.22, 7.1 + i * 0.22, t) * fade;
        s.visible = show > 0;
        s.material.opacity = show;
      });
    },
  };
}

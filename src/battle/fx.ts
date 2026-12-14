/** Black-powder volleys: muzzle flash, smoke, strike dust and a short flash of light. */
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Color, Group, NormalBlending, PerspectiveCamera, PointLight, Points,
  ShaderMaterial, Vector3,
} from 'three';
import { rng } from '../core/util';
import { ground } from './terrain';
import type { Shot } from './soldiers';

function cloud(capacity: number, additive: boolean, height: { value: number }) {
  const g = new BufferGeometry();
  const attribute = (name: string, size: number) => {
    const a = new BufferAttribute(new Float32Array(capacity * size), size);
    g.setAttribute(name, a);
    return a;
  };
  const position = attribute('position', 3), color = attribute('tint', 3), size = attribute('size', 1), alpha = attribute('alpha', 1);
  const material = new ShaderMaterial({
    uniforms: { height },
    vertexShader: `attribute vec3 tint; attribute float size; attribute float alpha; uniform float height;
      varying vec3 vTint; varying float vAlpha;
      void main(){
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(size * height * projectionMatrix[1][1] * 0.5 / -mv.z, 0.0, 900.0);
        vTint = tint; vAlpha = alpha * smoothstep(0.05, 0.4, -mv.z);
      }`,
    fragmentShader: `varying vec3 vTint; varying float vAlpha;
      void main(){
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float a = vAlpha * (1.0 - smoothstep(0.2, 1.0, d));
        if (a < 0.004) discard;
        gl_FragColor = vec4(vTint, a);
      }`,
    transparent: true, depthWrite: false, blending: additive ? AdditiveBlending : NormalBlending,
  });
  const points = new Points(g, material);
  points.frustumCulled = false;
  points.userData.noDepth = true;
  let n = 0;
  return {
    points,
    reset: () => (n = 0),
    add(p: Vector3, c: Color, s: number, a: number) {
      if (n >= capacity || a <= 0) return;
      position.setXYZ(n, p.x, p.y, p.z);
      color.setXYZ(n, c.r, c.g, c.b);
      size.setX(n, s);
      alpha.setX(n, a);
      n++;
    },
    commit() {
      g.setDrawRange(0, n);
      for (const a of [position, color, size, alpha]) a.needsUpdate = true;
    },
  };
}

export function makeEffects() {
  const height = { value: 1920 };
  const smoke = cloud(2600, false, height), fire = cloud(600, true, height), dust = cloud(2600, false, height);
  const group = new Group();
  const lights = [0, 1, 2].map(() => new PointLight('#ffb35a', 0, 5, 2));
  group.add(smoke.points, dust.points, fire.points, ...lights);
  const p = new Vector3(), grey = new Color('#b9b6ae'), earth = new Color('#8c7050'), hot = new Color(), white = new Color('#fff1c0');
  const orange = new Color('#ff8a1e');

  return {
    group,
    update(t: number, shots: Shot[], muzzles: { at: Vector3; dir: Vector3 }[], _camera: PerspectiveCamera, pixels: number) {
      height.value = pixels;
      smoke.reset();
      fire.reset();
      dust.reset();
      let light = 0;
      for (const l of lights) l.intensity = 0;
      shots.forEach((h, i) => {
        const age = t - h.t;
        if (age < 0 || age > 3.2) return;
        const { at, dir } = muzzles[i];
        const r = rng(i * 977 + 5);
        if (age < 0.09) {
          const k = 1 - age / 0.09;
          for (let j = 0; j < 7; j++) {
            p.copy(at).addScaledVector(dir, j * 0.04);
            hot.copy(white).lerp(orange, j / 6);
            fire.add(p, hot, (0.2 - j * 0.018) * (0.6 + k), k);
          }
          if (light < lights.length) {
            lights[light].position.copy(at).addScaledVector(dir, 0.15);
            lights[light++].intensity = 3.5 * k;
          }
        }
        for (let j = 0; j < 14; j++) {
          const reach = (0.1 + r() * 0.65) * (1 - Math.exp(-age * 4));
          p.copy(at).addScaledVector(dir, reach);
          p.x += (r() - 0.5) * 0.3 * Math.min(1, age) + age * 0.07;
          p.y += (r() - 0.35) * 0.22 * Math.min(1.5, age) + age * 0.05;
          p.z += (r() - 0.5) * 0.3 * Math.min(1, age);
          smoke.add(p, grey, 0.07 + Math.min(age, 2) * 0.13 * (0.6 + r()), 0.15 * Math.max(0, 1 - age / 3.2) * Math.min(1, age * 25));
        }
        if (age < 0.9) {
          for (let j = 0; j < 26; j++) {
            const a = r() * Math.PI * 2, out = r() * 0.55, up = 0.5 + r() * 1.3;
            p.set(h.x + Math.cos(a) * out * age, ground(h.x, h.z) + Math.max(0, up * age - 2.6 * age * age), h.z + Math.sin(a) * out * age);
            const chunk = j < 16;
            dust.add(p, earth, chunk ? 0.012 + r() * 0.015 : 0.07 + age * 0.3, (chunk ? 0.95 : 0.3) * (1 - age / 0.9));
          }
        }
      });
      smoke.commit();
      fire.commit();
      dust.commit();
    },
  };
}

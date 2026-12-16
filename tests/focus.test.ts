import { describe, expect, it } from 'vitest';
import { sampleCamera } from '../src/animation/interpolate';
import { createDoc } from '../src/core/defaults';
import { cameraAt } from '../src/scene/camera';
import { Vector3 } from 'three';
import type { CameraKey } from '../src/core/types';

const key = (time: number, focus?: [number, number, number]): CameraKey =>
  ({ id: `k${time}`, time, position: [0, 1, 5], target: [0, 1, 0], fov: 35, ease: 'bezier', bezier: [0, 0, 1, 1], ...(focus ? { focus } : {}) });

describe('camera focus', () => {
  it('is absent when no key sets one', () => {
    const doc = createDoc();
    doc.animation.cameraKeys = [key(0), key(2)];
    expect(sampleCamera(doc.animation, 1)?.focus).toBeUndefined();
  });
  it('glides between keys, and a key without one focuses on its own target', () => {
    const doc = createDoc();
    doc.animation.cameraKeys = [key(0), key(2, [2, 1, 2])];
    const f = sampleCamera(doc.animation, 1)!.focus!;
    expect(f[0]).toBeCloseTo(1); expect(f[2]).toBeCloseTo(1);
    expect(sampleCamera(doc.animation, 2)!.focus).toEqual([2, 1, 2]);
  });
  it('follows the subject in follow mode', () => {
    const doc = createDoc();
    doc.camera.focus = [0, 1, 0];
    expect(cameraAt(doc, { center: new Vector3(), radius: 1, minY: 0 }, 0).focus?.toArray()).toEqual([0, 1, 0]);
  });
});

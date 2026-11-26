import type { BoneData, SkinSettings } from '../core/types';
import type { SkinResult } from '../rig/skinning';

/** Runs automatic skinning in a Web Worker; only the most recent request is applied. */
export class SkinService {
  private worker!: Worker;
  private job = 0;
  private waiting: ((r: SkinResult) => void) | null = null;
  private failing: ((e: Error) => void) | null = null;

  setMesh(positions: Float32Array, index: Uint32Array) {
    this.worker?.terminate();
    this.worker = new Worker(new URL('../rig/skin.worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (e) => {
      if (e.data.job !== this.job) return;
      if (e.data.error) this.failing?.(new Error(e.data.error));
      else this.waiting?.(e.data.result);
    };
    this.worker.onerror = (e) => this.failing?.(new Error(e.message || 'The skinning worker failed.'));
    this.worker.postMessage({ type: 'mesh', positions, index }, [positions.buffer, index.buffer]);
  }

  compute(bones: BoneData[], settings: SkinSettings): Promise<SkinResult> {
    this.job += 1;
    return new Promise((resolve, reject) => {
      this.waiting = resolve;
      this.failing = reject;
      this.worker.postMessage({
        type: 'weights',
        job: this.job,
        settings,
        bones: bones.map(({ id, head, tail, radius, strength }) => ({ id, head, tail, radius, strength })),
      });
    });
  }

  dispose() {
    this.worker?.terminate();
  }
}

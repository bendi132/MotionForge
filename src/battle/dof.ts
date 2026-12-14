import type { Material, Mesh, WebGLRenderer, WebGLRenderTarget } from 'three';
import { BokehPass } from 'three/examples/jsm/postprocessing/BokehPass.js';

/** Depth of field whose depth pass keeps each mesh's own vertex animation (userData.depthMaterial). */
export class CrowdBokehPass extends BokehPass {
  override render(renderer: WebGLRenderer, writeBuffer: WebGLRenderTarget, readBuffer: WebGLRenderTarget, deltaTime: number, maskActive: boolean) {
    const self = this as unknown as { _materialDepth: Material };
    const swapped: [Mesh, Material | Material[]][] = [];
    this.scene.traverseVisible((o) => {
      const m = o as Mesh;
      if (m.userData.noDepth) { m.visible = false; swapped.push([m, m.material]); return; }
      if (!m.isMesh) return;
      swapped.push([m, m.material]);
      m.material = (m.userData.depthMaterial as Material | undefined) ?? self._materialDepth;
    });
    const depth = self._materialDepth;
    const scene = this.scene as unknown as { overrideMaterial: Material | null };
    // BokehPass assigns the override material itself; block that for this render.
    Object.defineProperty(scene, 'overrideMaterial', { get: () => null, set: () => {}, configurable: true });
    try {
      super.render(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
    } finally {
      delete (scene as { overrideMaterial?: unknown }).overrideMaterial;
      scene.overrideMaterial = null;
      self._materialDepth = depth;
      for (const [m, material] of swapped) { m.material = material; if (m.userData.noDepth) m.visible = true; }
    }
  }
}

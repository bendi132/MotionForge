import { buildTopology, computeWeights, type SkinBone, type Topology } from './skinning';
import type { SkinSettings } from '../core/types';

type Request =
  | { type: 'mesh'; positions: Float32Array; index: Uint32Array }
  | { type: 'weights'; job: number; bones: SkinBone[]; settings: SkinSettings };

let topology: Topology | null = null;
const ctx = self as unknown as Worker;

ctx.onmessage = (e: MessageEvent<Request>) => {
  const msg = e.data;
  try {
    if (msg.type === 'mesh') {
      topology = buildTopology(msg.positions, msg.index);
    } else if (topology) {
      const result = computeWeights(topology, msg.bones, msg.settings);
      ctx.postMessage({ job: msg.job, result }, [result.indices.buffer, result.weights.buffer, result.parts.buffer]);
    } else {
      ctx.postMessage({ job: msg.job, error: 'No mesh is loaded.' });
    }
  } catch (err) {
    ctx.postMessage({ job: msg.type === 'weights' ? msg.job : -1, error: String(err) });
  }
};

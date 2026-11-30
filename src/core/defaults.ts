import type { ProjectDoc, SkinSettings } from './types';
import { ENVIRONMENTS, environmentFor, lightingFor } from '../scene/presets';

export const defaultSkin = (): SkinSettings => ({
  mode: 'smooth', falloff: 1, smoothness: 3, paint: [], parts: {}, useImported: false,
});

export function createDoc(): ProjectDoc {
  return {
    rig: { bones: [], front: '+z', legs: {} },
    skin: defaultSkin(),
    animation: { duration: 4, loop: true, tracks: {}, cameraKeys: [], modelKeys: [], travel: { enabled: false, speed: 0.5, heading: 0 } },
    model: { position: [0, 0, 0], rotation: [0, 0, 0], scale: 1, autoGround: true },
    materials: {},
    environment: environmentFor('forest'),
    lighting: lightingFor(ENVIRONMENTS.forest.lighting),
    effects: { ...ENVIRONMENTS.forest.effects },
    camera: { mode: 'free', position: [3.4, 2.1, 3.6], target: [0, 0.45, 0], fov: 35, orbitSpeed: 15 },
    props: [],
    texts: [],
    shots: [],
    savedMaterials: [],
    render: { resolution: '1080p', fps: 30, quality: 'good', duration: 4, filename: 'motionforge-animation' },
  };
}

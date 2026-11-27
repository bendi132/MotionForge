import type { EffectSettings, EnvironmentSettings, LightingSettings } from '../core/types';

type LightLook = Omit<LightingSettings, 'preset' | 'shadows' | 'shadowSoftness'>;
const NO_SHADOWS = new Set(['brightfield']);

export const LIGHTING: Record<string, { label: string; look: LightLook }> = {
  daylight: { label: 'Natural daylight', look: { sunColor: '#fff3df', sunIntensity: 2.8, sunAzimuth: 35, sunElevation: 52, ambient: 0.7, envIntensity: 0.45, rim: 0.8, point: 0, pointColor: '#ffd6a0', spot: 0, exposure: 1 } },
  sunset: { label: 'Warm sunset', look: { sunColor: '#ff9d52', sunIntensity: 3.2, sunAzimuth: 70, sunElevation: 16, ambient: 0.45, envIntensity: 0.3, rim: 1.4, point: 0, pointColor: '#ff9040', spot: 0, exposure: 1.05 } },
  moonlight: { label: 'Cool moonlight', look: { sunColor: '#9dbcff', sunIntensity: 1.6, sunAzimuth: -45, sunElevation: 40, ambient: 0.45, envIntensity: 0.2, rim: 1.6, point: 2, pointColor: '#6f8dff', spot: 0, exposure: 1.1 } },
  studio: { label: 'Dramatic studio', look: { sunColor: '#ffffff', sunIntensity: 2.4, sunAzimuth: 55, sunElevation: 38, ambient: 0.15, envIntensity: 0.25, rim: 2.2, point: 0, pointColor: '#ffffff', spot: 25, exposure: 1 } },
  scientific: { label: 'Soft scientific', look: { sunColor: '#ffffff', sunIntensity: 1.6, sunAzimuth: 20, sunElevation: 65, ambient: 1.1, envIntensity: 0.7, rim: 0.5, point: 0, pointColor: '#ffffff', spot: 0, exposure: 1 } },
  brightfield: { label: 'Microscope brightfield', look: { sunColor: '#fffaf0', sunIntensity: 0.9, sunAzimuth: 20, sunElevation: 85, ambient: 1.6, envIntensity: 0.6, rim: 0, point: 0, pointColor: '#ffffff', spot: 0, exposure: 1.05 } },
  macro: { label: 'Cinematic macro', look: { sunColor: '#ffe3bd', sunIntensity: 3.4, sunAzimuth: -35, sunElevation: 42, ambient: 0.5, envIntensity: 0.35, rim: 2, point: 3, pointColor: '#ffb36b', spot: 0, exposure: 1.02 } },
};

export const lightingFor = (preset: string): LightingSettings => ({
  preset,
  shadows: !NO_SHADOWS.has(preset),
  shadowSoftness: 3,
  ...(LIGHTING[preset] ?? LIGHTING.daylight).look,
});

interface EnvPreset {
  label: string;
  lighting: string;
  effects: EffectSettings;
  /** Camera to start from when the preset is applied. */
  camera?: { position: [number, number, number]; target: [number, number, number]; fov: number };
  look: Pick<EnvironmentSettings, 'groundColor' | 'skyTop' | 'skyBottom' | 'density' | 'roughness' | 'fog' | 'particles'>;
}

const fx = (dof: boolean, bloom = 0, ao = true, aperture = 0.35, vignette = 0): EffectSettings => ({ ao, dof, aperture, bloom, vignette });

/** Ready-made premium colour sets for the backdrop. They only change colours, not the scene objects. */
export const BACKDROPS: Record<string, { label: string; skyTop: string; skyBottom: string; groundColor: string; sky: 'gradient' | 'solid' | 'glow' }> = {
  studio: { label: 'Studio grey', skyTop: '#d9dadd', skyBottom: '#f4f4f2', groundColor: '#e7e7e4', sky: 'glow' },
  midnight: { label: 'Midnight teal', skyTop: '#0b1c24', skyBottom: '#1e4a52', groundColor: '#0d2228', sky: 'glow' },
  sakura: { label: 'Sakura dusk', skyTop: '#f3c9d6', skyBottom: '#fbeee6', groundColor: '#e9c3c9', sky: 'gradient' },
  sand: { label: 'Warm sand', skyTop: '#e8d3a8', skyBottom: '#faf1de', groundColor: '#d8b98a', sky: 'gradient' },
  aurora: { label: 'Aurora', skyTop: '#143b3a', skyBottom: '#5fb3a1', groundColor: '#0e2a2b', sky: 'glow' },
  ink: { label: 'Ink black', skyTop: '#16161a', skyBottom: '#2a2a31', groundColor: '#0b0b0e', sky: 'solid' },
  pond: { label: 'Pond green', skyTop: '#c9d8b4', skyBottom: '#eef3df', groundColor: '#b6c79a', sky: 'glow' },
};

export const ENVIRONMENTS: Record<string, EnvPreset> = {
  forest: { label: 'Mossy forest floor', lighting: 'macro', effects: fx(true), look: { groundColor: '#46561f', skyTop: '#16261a', skyBottom: '#7d9066', density: 1, roughness: 0.55, fog: 0.035, particles: 0.35 } },
  rainforest: { label: 'Tropical rainforest', lighting: 'daylight', effects: fx(true), look: { groundColor: '#38461c', skyTop: '#2d5a45', skyBottom: '#a9c9a0', density: 1, roughness: 0.6, fog: 0.045, particles: 0.5 } },
  desert: { label: 'Sandy desert', lighting: 'sunset', effects: fx(false), look: { groundColor: '#c99a5c', skyTop: '#4f7fb8', skyBottom: '#f0cfa0', density: 0.5, roughness: 0.8, fog: 0.012, particles: 0 } },
  rocky: { label: 'Rocky terrain', lighting: 'daylight', effects: fx(false), look: { groundColor: '#6e6760', skyTop: '#506f94', skyBottom: '#c6cfd6', density: 0.9, roughness: 0.9, fog: 0.014, particles: 0 } },
  pond: { label: 'Freshwater pond', lighting: 'daylight', effects: fx(false), look: { groundColor: '#4a4a2c', skyTop: '#5f8fc0', skyBottom: '#cfe0d8', density: 0.8, roughness: 0.35, fog: 0.018, particles: 0.15 } },
  underwater: { label: 'Underwater', lighting: 'scientific', effects: fx(true, 0.15), look: { groundColor: '#8b8660', skyTop: '#0b3d63', skyBottom: '#1d7d8c', density: 0.8, roughness: 0.5, fog: 0.085, particles: 0.8 } },
  laboratory: { label: 'Scientific laboratory', lighting: 'scientific', effects: fx(false), look: { groundColor: '#c9d1d6', skyTop: '#8d9aa6', skyBottom: '#dfe5e8', density: 0.6, roughness: 0, fog: 0.008, particles: 0 } },
  studio: { label: 'Dark studio', lighting: 'studio', effects: fx(false), look: { groundColor: '#26282d', skyTop: '#08090b', skyBottom: '#1d2026', density: 0, roughness: 0, fog: 0.03, particles: 0 } },
  white: { label: 'Clean white', lighting: 'scientific', effects: fx(false), look: { groundColor: '#f2f2ef', skyTop: '#ffffff', skyBottom: '#f4f4f2', density: 0, roughness: 0, fog: 0, particles: 0 } },
  microscope: { label: 'Microscope: pond sample', lighting: 'brightfield', effects: fx(true, 0, false, 0.5, 0.8), camera: { position: [0, 28, 0.001], target: [0, 0, 0], fov: 35 }, look: { groundColor: '#e9eadb', skyTop: '#f1f0df', skyBottom: '#e9eadb', density: 1, roughness: 0, fog: 0, particles: 0 } },
  abstract: { label: 'Abstract cinematic', lighting: 'studio', effects: fx(true, 0.45), look: { groundColor: '#2b2548', skyTop: '#05030f', skyBottom: '#3a1d4f', density: 0.7, roughness: 0, fog: 0.03, particles: 0.6 } },
};

export const environmentFor = (preset: string): EnvironmentSettings => ({
  preset,
  scale: 1,
  seed: 7,
  groundTexture: null,
  backgroundImage: null,
  micronsPerUnit: 10,
  ...(ENVIRONMENTS[preset] ?? ENVIRONMENTS.forest).look,
});

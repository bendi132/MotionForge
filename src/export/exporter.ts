import { BufferTarget, CanvasSource, Mp4OutputFormat, Output, Quality, canEncodeVideo } from 'mediabunny';
import hmeUrl from 'h264-mp4-encoder/embuild/dist/h264-mp4-encoder.web.js?url';
import type { RenderSettings } from '../core/types';

export const RESOLUTIONS: Record<RenderSettings['resolution'], [number, number]> = {
  '720p': [1280, 720],
  '1080p': [1920, 1080],
  '1440p': [2560, 1440],
  '4k': [3840, 2160],
};

export const dimensions = (s: Pick<RenderSettings, 'resolution' | 'portrait'>): [number, number] => {
  const [w, h] = RESOLUTIONS[s.resolution];
  return s.portrait ? [h, w] : [w, h];
};

const BITS_PER_PIXEL = { draft: 0.07, good: 0.14, high: 0.24 };
const QUANTIZER = { draft: 34, good: 27, high: 21 };

export const bitrateFor = (s: RenderSettings) => {
  const [w, h] = dimensions(s);
  return Math.round(Math.min(80e6, Math.max(1e6, w * h * s.fps * BITS_PER_PIXEL[s.quality])));
};

/** `hardware`: the browser's WebCodecs H.264 encoder. `software`: the bundled WebAssembly encoder. */
export type EncoderKind = 'webcodecs' | 'wasm';

export async function chooseEncoder(s: RenderSettings): Promise<EncoderKind | null> {
  const [width, height] = dimensions(s);
  if (typeof VideoEncoder !== 'undefined') {
    try {
      if (await canEncodeVideo('avc', { width, height, quality: new Quality({ bitrate: bitrateFor(s) }) })) return 'webcodecs';
    } catch {
      // Fall through to the software encoder.
    }
  }
  // The software encoder runs out of memory above 1080p.
  return width * height <= 1920 * 1080 && typeof WebAssembly !== 'undefined' ? 'wasm' : null;
}

export interface FrameSource {
  maxSize: number;
  ready(): Promise<unknown>;
  beginExport(width: number, height: number): void;
  renderFrame(time: number): HTMLCanvasElement;
  endExport(): void;
}

export interface Progress {
  frame: number;
  total: number;
  /** Seconds, or null until enough frames were timed. */
  remaining: number | null;
  encoder: EncoderKind;
}

export class Cancelled extends Error {
  constructor() {
    super('Export cancelled.');
  }
}

/** Lets the interface repaint and react to clicks; not throttled in background tabs like timers. */
const breathe = () =>
  new Promise<void>((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(null);
  });

interface Sink {
  add(canvas: HTMLCanvasElement, index: number): Promise<void>;
  finish(): Promise<Uint8Array>;
  abort(): Promise<void>;
}

async function webcodecsSink(canvas: HTMLCanvasElement, s: RenderSettings): Promise<Sink> {
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
  const source = new CanvasSource(canvas, {
    codec: 'avc', quality: new Quality({ bitrate: bitrateFor(s) }), keyFrameInterval: 2,
  });
  output.addVideoTrack(source, { frameRate: s.fps });
  await output.start();
  return {
    add: (_c, i) => source.add(i / s.fps, 1 / s.fps),
    async finish() {
      await output.finalize();
      return new Uint8Array(target.buffer!);
    },
    abort: () => output.cancel(),
  };
}

type HME = { createH264MP4Encoder(): Promise<import('h264-mp4-encoder').H264MP4Encoder> };
let hme: Promise<HME> | null = null;

function loadSoftwareEncoder(): Promise<HME> {
  hme ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = hmeUrl;
    script.onload = () => resolve((window as unknown as { HME: HME }).HME);
    script.onerror = () => {
      hme = null;
      reject(new Error('The software video encoder could not be loaded.'));
    };
    document.head.appendChild(script);
  });
  return hme;
}

async function wasmSink(s: RenderSettings): Promise<Sink> {
  const [width, height] = dimensions(s);
  const encoder = await (await loadSoftwareEncoder()).createH264MP4Encoder();
  encoder.width = width;
  encoder.height = height;
  encoder.frameRate = s.fps;
  encoder.quantizationParameter = QUANTIZER[s.quality];
  encoder.speed = s.quality === 'high' ? 3 : 7;
  encoder.groupOfPictures = s.fps * 2;
  encoder.initialize();
  const copy = document.createElement('canvas');
  copy.width = width;
  copy.height = height;
  const context = copy.getContext('2d', { willReadFrequently: true })!;
  return {
    async add(canvas) {
      context.drawImage(canvas, 0, 0, width, height);
      encoder.addFrameRgba(context.getImageData(0, 0, width, height).data);
    },
    async finish() {
      encoder.finalize();
      const data = encoder.FS.readFile(encoder.outputFilename).slice();
      encoder.delete();
      return data;
    },
    async abort() {
      try {
        encoder.finalize();
      } finally {
        encoder.delete();
      }
    },
  };
}

export async function exportVideo(
  source: FrameSource,
  settings: RenderSettings,
  onProgress: (p: Progress) => void,
  signal: AbortSignal,
  force?: EncoderKind,
): Promise<{ blob: Blob; encoder: EncoderKind }> {
  const [width, height] = dimensions(settings);
  if (Math.max(width, height) > source.maxSize) throw new Error('This graphics card cannot render at that resolution.');
  const encoder = force ?? (await chooseEncoder(settings));
  if (!encoder) throw new Error('This browser cannot encode MP4 at that resolution. Choose 1080p or lower.');
  const total = Math.max(1, Math.round(settings.duration * settings.fps));
  await source.ready();
  let sink: Sink | null = null;
  source.beginExport(width, height);
  try {
    const canvas = source.renderFrame(0);
    sink = encoder === 'webcodecs' ? await webcodecsSink(canvas, settings) : await wasmSink(settings);
    const started = performance.now();
    for (let i = 0; i < total; i++) {
      if (signal.aborted) throw new Cancelled();
      source.renderFrame(i / settings.fps);
      await sink.add(canvas, i);
      const elapsed = (performance.now() - started) / 1000;
      onProgress({ frame: i + 1, total, encoder, remaining: i >= 2 ? (elapsed / (i + 1)) * (total - i - 1) : null });
      await breathe();
    }
    if (signal.aborted) throw new Cancelled();
    const data = await sink.finish();
    sink = null;
    return { blob: new Blob([data.slice()], { type: 'video/mp4' }), encoder };
  } finally {
    if (sink) await sink.abort().catch(() => undefined);
    source.endExport();
  }
}

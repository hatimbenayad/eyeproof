import sharp from 'sharp';
import type { PixelSurface } from '../types/pixel.js';

export interface CompareSurfacesOptions {
  readonly channelTolerance?: number | undefined;
  readonly maxDiffPercent?: number | undefined;
}

export interface SurfaceDiffResult {
  readonly width: number;
  readonly height: number;
  readonly totalPixels: number;
  readonly changedPixels: number;
  readonly diffPercent: number;
  readonly passed: boolean;
  readonly dimensionMismatch: boolean;
  readonly diffPng: Buffer | null;
}

export async function compareSurfaces(
  baseline: PixelSurface,
  current: PixelSurface,
  options: CompareSurfacesOptions = {},
): Promise<SurfaceDiffResult> {
  const tolerance = options.channelTolerance ?? 12;
  const maxDiffPercent = options.maxDiffPercent ?? 0.5;

  const width = Math.max(baseline.width, current.width);
  const height = Math.max(baseline.height, current.height);
  const totalPixels = Math.max(1, width * height);
  const dimensionMismatch =
    baseline.width !== current.width || baseline.height !== current.height;

  const diffBuf = Buffer.alloc(width * height * 4);
  let changedPixels = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const outIdx = (y * width + x) * 4;
      const inBase = x < baseline.width && y < baseline.height;
      const inCurr = x < current.width && y < current.height;

      if (!inBase || !inCurr) {
        changedPixels++;
        diffBuf[outIdx] = 255;
        diffBuf[outIdx + 1] = 45;
        diffBuf[outIdx + 2] = 85;
        diffBuf[outIdx + 3] = 255;
        continue;
      }

      const bIdx = (y * baseline.width + x) * 4;
      const cIdx = (y * current.width + x) * 4;

      const br = baseline.data[bIdx] ?? 0;
      const bg = baseline.data[bIdx + 1] ?? 0;
      const bb = baseline.data[bIdx + 2] ?? 0;
      const ba = baseline.data[bIdx + 3] ?? 255;

      const cr = current.data[cIdx] ?? 0;
      const cg = current.data[cIdx + 1] ?? 0;
      const cb = current.data[cIdx + 2] ?? 0;
      const ca = current.data[cIdx + 3] ?? 255;

      const maxDelta = Math.max(
        Math.abs(br - cr),
        Math.abs(bg - cg),
        Math.abs(bb - cb),
        Math.abs(ba - ca),
      );

      if (maxDelta > tolerance) {
        changedPixels++;
        diffBuf[outIdx] = 255;
        diffBuf[outIdx + 1] = 45;
        diffBuf[outIdx + 2] = 85;
        diffBuf[outIdx + 3] = 255;
      } else {
        // Dim unchanged pixels so regressions pop visually
        diffBuf[outIdx] = Math.round(cr * 0.35);
        diffBuf[outIdx + 1] = Math.round(cg * 0.35);
        diffBuf[outIdx + 2] = Math.round(cb * 0.35);
        diffBuf[outIdx + 3] = 255;
      }
    }
  }

  const diffPercent = Math.round((changedPixels / totalPixels) * 10000) / 100;
  const passed = diffPercent <= maxDiffPercent;

  const diffPng =
    changedPixels > 0
      ? await sharp(diffBuf, {
          raw: { width, height, channels: 4 },
        })
          .png()
          .toBuffer()
      : null;

  return {
    width,
    height,
    totalPixels,
    changedPixels,
    diffPercent,
    passed,
    dimensionMismatch,
    diffPng,
  };
}

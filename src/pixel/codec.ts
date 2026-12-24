import sharp from 'sharp';
import type { PixelSurface } from '../types/pixel.js';

export interface RGBA {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a: number;
}

/**
 * Decodes a PNG buffer into a flat 4-channel RGBA PixelSurface via sharp.
 * Called once per viewport capture and shared read-only across all pixel detectors.
 */
export async function decodePngToSurface(
  pngBuffer: Buffer,
): Promise<PixelSurface> {
  const { data, info } = await sharp(pngBuffer)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  return {
    width: info.width,
    height: info.height,
    channels: 4,
    data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
  };
}

/**
 * Reads an RGBA pixel at integer coordinates (x, y), returning null if out of bounds.
 */
export function getPixelAt(
  surface: PixelSurface,
  x: number,
  y: number,
): RGBA | null {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  if (ix < 0 || iy < 0 || ix >= surface.width || iy >= surface.height) {
    return null;
  }
  const offset = (iy * surface.width + ix) * 4;
  return {
    r: surface.data[offset] ?? 0,
    g: surface.data[offset + 1] ?? 0,
    b: surface.data[offset + 2] ?? 0,
    a: surface.data[offset + 3] ?? 255,
  };
}

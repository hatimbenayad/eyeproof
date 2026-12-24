import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { decodePngToSurface } from '../../src/pixel/codec.js';
import { compareSurfaces } from '../../src/pixel/diff.js';

async function solidSurface(
  width: number,
  height: number,
  r: number,
  g: number,
  b: number,
) {
  const png = await sharp({
    create: {
      width,
      height,
      channels: 4,
      background: { r, g, b, alpha: 1 },
    },
  })
    .png()
    .toBuffer();
  return await decodePngToSurface(png);
}

describe('compareSurfaces (pixel diff engine)', () => {
  it('returns 0% diff and passed=true for identical surfaces', async () => {
    const a = await solidSurface(40, 40, 20, 40, 80);
    const b = await solidSurface(40, 40, 20, 40, 80);
    const res = await compareSurfaces(a, b);
    expect(res.changedPixels).toBe(0);
    expect(res.diffPercent).toBe(0);
    expect(res.passed).toBe(true);
    expect(res.dimensionMismatch).toBe(false);
  });

  it('detects pixel changes above channelTolerance and produces a valid diff PNG', async () => {
    const a = await solidSurface(40, 40, 255, 255, 255);
    const b = await solidSurface(40, 40, 255, 255, 255);
    // Paint a 10x10 red block in b (100 / 1600 = 6.25% changed)
    for (let y = 0; y < 10; y++) {
      for (let x = 0; x < 10; x++) {
        const idx = (y * 40 + x) * 4;
        b.data[idx] = 220;
        b.data[idx + 1] = 20;
        b.data[idx + 2] = 20;
      }
    }

    const res = await compareSurfaces(a, b, { maxDiffPercent: 1.0 });
    expect(res.changedPixels).toBe(100);
    expect(res.diffPercent).toBeCloseTo(6.25, 2);
    expect(res.passed).toBe(false);
    expect(res.diffPng).not.toBeNull();
    const meta = await sharp(res.diffPng!).metadata();
    expect(meta.width).toBe(40);
    expect(meta.height).toBe(40);
  });

  it('flags dimensionMismatch when heights or widths diverge', async () => {
    const a = await solidSurface(40, 40, 255, 255, 255);
    const b = await solidSurface(40, 50, 255, 255, 255);
    const res = await compareSurfaces(a, b, { maxDiffPercent: 5.0 });
    expect(res.dimensionMismatch).toBe(true);
    expect(res.changedPixels).toBe(40 * 10);
    expect(res.passed).toBe(false);
  });
});

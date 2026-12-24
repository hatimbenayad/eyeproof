import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { decodePngToSurface, getPixelAt } from '../../src/pixel/codec.js';

describe('decodePngToSurface & getPixelAt', () => {
  it('decodes a PNG buffer into an exact 4-channel RGBA PixelSurface', async () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="10">
      <rect x="0" y="0" width="10" height="10" fill="#ff0000"/>
      <rect x="10" y="0" width="10" height="10" fill="#0033ff"/>
    </svg>`;
    const png = await sharp(Buffer.from(svg)).png().toBuffer();

    const surface = await decodePngToSurface(png);
    expect(surface.width).toBe(20);
    expect(surface.height).toBe(10);
    expect(surface.channels).toBe(4);
    expect(surface.data.length).toBe(20 * 10 * 4);

    const leftPixel = getPixelAt(surface, 3, 5);
    expect(leftPixel).toEqual({ r: 255, g: 0, b: 0, a: 255 });

    const rightPixel = getPixelAt(surface, 15, 5);
    expect(rightPixel).toEqual({ r: 0, g: 51, b: 255, a: 255 });
  });

  it('clamps or returns null for out-of-bounds pixel lookups', async () => {
    const png = await sharp({
      create: {
        width: 4,
        height: 4,
        channels: 3,
        background: { r: 12, g: 34, b: 56 },
      },
    })
      .png()
      .toBuffer();

    const surface = await decodePngToSurface(png);
    expect(surface.channels).toBe(4);
    expect(getPixelAt(surface, 0, 0)).toEqual({ r: 12, g: 34, b: 56, a: 255 });
    expect(getPixelAt(surface, -1, 0)).toBeNull();
    expect(getPixelAt(surface, 4, 0)).toBeNull();
    expect(getPixelAt(surface, 0, 4)).toBeNull();
  });
});

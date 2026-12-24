import { describe, expect, it } from 'vitest';
import {
  contrastRatio,
  otsuThreshold,
  parseCssRgb,
  relativeLuminance,
  rgbDistance,
  rgbToHex,
} from '../../src/pixel/color.js';

describe('WCAG 2.1 Color & CV Math', () => {
  it('computes exact WCAG 2.1 contrast ratios for canonical color pairs', () => {
    const black = { r: 0, g: 0, b: 0 };
    const white = { r: 255, g: 255, b: 255 };
    const grayAA = { r: 118, g: 118, b: 118 }; // #767676
    const faintGray = { r: 184, g: 184, b: 184 }; // #b8b8b8

    expect(contrastRatio(relativeLuminance(black), relativeLuminance(white))).toBeCloseTo(
      21,
      2,
    );
    expect(contrastRatio(relativeLuminance(white), relativeLuminance(white))).toBeCloseTo(
      1,
      2,
    );
    expect(contrastRatio(relativeLuminance(grayAA), relativeLuminance(white))).toBeCloseTo(
      4.54,
      1,
    );
    expect(
      contrastRatio(relativeLuminance(faintGray), relativeLuminance(white)),
    ).toBeCloseTo(1.98, 1);
  });

  it('parses CSS rgb/rgba strings and formats hex colors', () => {
    expect(parseCssRgb('rgb(15, 23, 42)')).toEqual({ r: 15, g: 23, b: 42, a: 1 });
    expect(parseCssRgb('rgba(255, 255, 255, 0.5)')).toEqual({
      r: 255,
      g: 255,
      b: 255,
      a: 0.5,
    });
    expect(rgbToHex({ r: 184, g: 184, b: 184 })).toBe('#b8b8b8');
    expect(rgbDistance({ r: 0, g: 0, b: 0 }, { r: 3, g: 4, b: 0 })).toBe(5);
  });

  it('computes deterministic 1D Otsu threshold on bimodal luminance arrays', () => {
    const samples = [
      0.04, 0.05, 0.06, 0.05, 0.07, 0.08, 0.05, 0.06,
      0.86, 0.88, 0.90, 0.91, 0.89, 0.92, 0.87, 0.90,
    ];
    const threshold = otsuThreshold(samples);
    expect(threshold).toBeGreaterThan(0.1);
    expect(threshold).toBeLessThan(0.85);
  });
});

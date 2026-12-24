import { getPixelAt } from '../pixel/codec.js';
import {
  contrastRatio,
  median,
  medianRgb,
  otsuThreshold,
  parseCssRgb,
  percentile,
  relativeLuminance,
  rgbDistance,
  rgbToHex,
} from '../pixel/color.js';
import type { PixelSurface, RGB } from '../types/pixel.js';
import type { BoundingBox } from '../types/report.js';
import {
  type Detector,
  type DetectorContext,
  type RawDefect,
  isElementIgnored,
  round2,
  roundBox,
} from './types.js';

const ALPHANUMERIC_RE = /[A-Za-z0-9\p{L}\p{N}]/u;

interface TileContrastResult {
  readonly contrastRatio: number;
  readonly fgLuminance: number;
  readonly bgLuminance: number;
  readonly fgRgb: RGB;
  readonly bgRgb: RGB;
  readonly tileBox: BoundingBox;
}

function sampleRingPixels(
  surface: PixelSurface,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): RGB[] {
  const ring: RGB[] = [];
  const stepX = Math.max(1, Math.floor((x1 - x0) / 40));

  for (let x = x0; x <= x1; x += stepX) {
    for (const dy of [-2, -1, 1, 2]) {
      const y = dy < 0 ? y0 + dy : y1 + dy;
      const px = getPixelAt(surface, x, y);
      if (px) ring.push(px);
    }
  }
  return ring;
}

function evaluateTile(
  surface: PixelSurface,
  tile: BoundingBox,
  cssColor: RGB,
  fontWeight: number,
  useOtsuFallback: boolean,
  isMultiTile: boolean,
): TileContrastResult | null {
  const x0 = Math.max(0, Math.floor(tile.x));
  const y0 = Math.max(0, Math.floor(tile.y));
  const x1 = Math.min(surface.width - 1, Math.floor(tile.x + tile.width - 1));
  const y1 = Math.min(surface.height - 1, Math.floor(tile.y + tile.height - 1));

  if (x1 - x0 < 3 || y1 - y0 < 4) {
    return null;
  }

  const ringPixels = sampleRingPixels(surface, x0, y0, x1, y1);
  const ringMedian = ringPixels.length > 0 ? medianRgb(ringPixels) : null;

  const glyphBandTop = Math.floor(y0 + (y1 - y0) * 0.1);
  const glyphBandBottom = Math.ceil(y0 + (y1 - y0) * 0.9);

  const allPixels: RGB[] = [];
  const bandPixels: RGB[] = [];

  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const px = getPixelAt(surface, x, y);
      if (!px) continue;
      allPixels.push(px);
      if (y >= glyphBandTop && y <= glyphBandBottom) {
        bandPixels.push(px);
      }
    }
  }

  if (allPixels.length < 12 || bandPixels.length < 6) {
    return null;
  }

  // Skip trailing whitespace tiles on multi-tile lines when text color is distinct from background
  if (isMultiTile && ringMedian) {
    const cssToRing = rgbDistance(cssColor, ringMedian);
    if (cssToRing > 30) {
      let maxDiffFromRing = 0;
      for (const p of bandPixels) {
        const d = rgbDistance(p, ringMedian);
        if (d > maxDiffFromRing) maxDiffFromRing = d;
      }
      if (maxDiffFromRing < 12) {
        return null;
      }
    }
  }

  if (useOtsuFallback) {
    const lums = allPixels.map((p) => relativeLuminance(p));
    const thresh = otsuThreshold(lums);
    const low: RGB[] = [];
    const high: RGB[] = [];
    for (let i = 0; i < allPixels.length; i++) {
      const p = allPixels[i];
      const l = lums[i];
      if (!p || l === undefined) continue;
      if (l <= thresh) low.push(p);
      else high.push(p);
    }
    if (low.length === 0 || high.length === 0) {
      const med = medianRgb(allPixels);
      const l = relativeLuminance(med);
      return {
        contrastRatio: 1,
        fgLuminance: l,
        bgLuminance: l,
        fgRgb: med,
        bgRgb: med,
        tileBox: tile,
      };
    }
    const lowRgb = medianRgb(low);
    const highRgb = medianRgb(high);
    const lLow = relativeLuminance(lowRgb);
    const lHigh = relativeLuminance(highRgb);
    const ringLum = ringMedian ? relativeLuminance(ringMedian) : lHigh;
    const bgIsHigh = Math.abs(lHigh - ringLum) <= Math.abs(lLow - ringLum);
    const fgRgb = bgIsHigh ? lowRgb : highRgb;
    const bgRgb = bgIsHigh ? highRgb : lowRgb;
    const fgLum = bgIsHigh ? lLow : lHigh;
    const bgLum = bgIsHigh ? lHigh : lLow;
    return {
      contrastRatio: contrastRatio(fgLum, bgLum),
      fgLuminance: fgLum,
      bgLuminance: bgLum,
      fgRgb,
      bgRgb,
      tileBox: tile,
    };
  }

  // Color-anchored core stroke sampling:
  // Sort glyph-band pixels by distance to CSS foreground color
  const scoredBand = bandPixels
    .map((p) => ({ p, dist: rgbDistance(p, cssColor) }))
    .sort((a, b) => a.dist - b.dist);

  const fgFraction = fontWeight >= 600 ? 0.07 : 0.04;
  const fgCount = Math.min(
    80,
    Math.max(3, Math.round(scoredBand.length * fgFraction)),
  );
  const fgPixels = scoredBand.slice(0, fgCount).map((s) => s.p);
  const fgRgb = medianRgb(fgPixels);
  const fgLums = fgPixels.map((p) => relativeLuminance(p));
  const fgLuminance = median(fgLums);

  // Separate interior background pixels (exclude top 30% closest to foreground)
  const scoredAll = allPixels
    .map((p) => ({ p, dist: rgbDistance(p, fgRgb) }))
    .sort((a, b) => a.dist - b.dist);

  const bgStartIdx = Math.floor(scoredAll.length * 0.35);
  const interiorBg = scoredAll.slice(bgStartIdx).map((s) => s.p);
  const bgPool =
    interiorBg.length >= 20 ? interiorBg : [...interiorBg, ...ringPixels];

  const bgLumsSorted = bgPool
    .map((p) => relativeLuminance(p))
    .sort((a, b) => a - b);

  const q25 = percentile(bgLumsSorted, 0.25);
  const q50 = percentile(bgLumsSorted, 0.5);
  const q75 = percentile(bgLumsSorted, 0.75);
  const iqr = q75 - q25;

  // For busy high-variance photo backgrounds, use worst-case quartile closest to fgLuminance
  let bgLuminance = q50;
  if (iqr > 0.15) {
    bgLuminance = fgLuminance < q50 ? q25 : q75;
  }

  const bgRgb = medianRgb(bgPool);
  const cr = contrastRatio(fgLuminance, bgLuminance);

  return {
    contrastRatio: cr,
    fgLuminance,
    bgLuminance,
    fgRgb,
    bgRgb,
    tileBox: tile,
  };
}

export const renderedContrastDetector: Detector = {
  name: 'rendered-contrast',
  description:
    'Computes WCAG 2.1 contrast ratios by sampling rendered foreground text pixels against local rendered background pixels from the screenshot.',

  run(ctx: DetectorContext): RawDefect[] {
    const { snapshot, surface, viewport } = ctx;
    const defects: RawDefect[] = [];

    for (const el of snapshot.elements) {
      if (!el.isVisible || el.isSrOnly || el.isDisabled || el.occludedByModal) {
        continue;
      }
      if (el.ariaHidden) continue;
      if (isElementIgnored(el, 'rendered-contrast')) continue;
      if (el.style.fontSize < 6) continue;
      if (el.textRects.length === 0) continue;
      if (!ALPHANUMERIC_RE.test(el.directText)) continue;

      const parsedColor = parseCssRgb(el.style.color);
      if (!parsedColor) continue;

      const parsedFill = parseCssRgb(el.style.textFillColor);
      const isInvertedBlend =
        el.style.mixBlendMode === 'difference' ||
        el.style.mixBlendMode === 'exclusion';
      const useOtsuFallback =
        isInvertedBlend || (parsedFill !== null && parsedFill.a < 0.1);

      const isLargeText =
        el.style.fontSize >= 24 ||
        (el.style.fontSize >= 18.66 && el.style.fontWeight >= 700);
      const requiredRatio = isLargeText ? 3.0 : 4.5;
      const isThinSmallText =
        el.style.fontSize <= 15 && el.style.fontWeight < 600;
      const effectivePassThreshold =
        ctx.profile === 'strict'
          ? requiredRatio
          : requiredRatio - (isThinSmallText ? 0.25 : 0.05);

      let worstTile: TileContrastResult | null = null;
      let totalTiles = 0;

      for (const lineRect of el.textRects) {
        if (lineRect.width < 4 || lineRect.height < 6) continue;

        const tiles: BoundingBox[] = [];
        if (lineRect.width > 120) {
          const tileWidth = Math.max(
            64,
            Math.min(120, Math.ceil(4 * el.style.fontSize)),
          );
          for (let offset = 0; offset < lineRect.width; offset += tileWidth) {
            const w = Math.min(tileWidth, lineRect.width - offset);
            if (w < 8) continue;
            tiles.push({
              x: lineRect.x + offset,
              y: lineRect.y,
              width: w,
              height: lineRect.height,
            });
          }
        } else {
          tiles.push(lineRect);
        }

        const isMultiTile = tiles.length > 1;
        for (const tile of tiles) {
          const res = evaluateTile(
            surface,
            tile,
            parsedColor,
            el.style.fontWeight,
            useOtsuFallback,
            isMultiTile,
          );
          if (!res) continue;
          totalTiles++;
          if (!worstTile || res.contrastRatio < worstTile.contrastRatio) {
            worstTile = res;
          }
        }
      }

      if (!worstTile) continue;
      if (worstTile.contrastRatio >= effectivePassThreshold) continue;

      const roundedCr = round2(worstTile.contrastRatio);
      const severity =
        ctx.profile === 'strict' || worstTile.contrastRatio < requiredRatio - 0.5
          ? 'error'
          : 'warning';
      const fgHex = rgbToHex(worstTile.fgRgb);
      const bgHex = rgbToHex(worstTile.bgRgb);

      defects.push({
        detector: 'rendered-contrast',
        severity,
        viewport: viewport.name,
        selector: el.selector,
        boundingBox: roundBox(el.effectiveClipRect ?? el.rect),
        message: `Rendered contrast ${roundedCr}:1 in ${el.selector} (${fgHex} on ${bgHex}) is below WCAG AA ${requiredRatio}:1.`,
        metrics: {
          contrastRatio: roundedCr,
          requiredRatio,
          isLargeText,
          fontSize: round2(el.style.fontSize),
          fontWeight: el.style.fontWeight,
          fgLuminance: round2(worstTile.fgLuminance),
          bgLuminance: round2(worstTile.bgLuminance),
          fgSampleHex: fgHex,
          bgSampleHex: bgHex,
          cssColorHex: rgbToHex(parsedColor),
          tileCount: totalTiles,
          worstTileBox: roundBox(worstTile.tileBox),
        },
        fixHint: `Rendered contrast is ${roundedCr.toFixed(2)}:1 (sampled ${fgHex} on ${bgHex}), below WCAG AA ${requiredRatio}:1 for ${isLargeText ? 'large' : 'normal'} text (${Math.round(el.style.fontSize)}px). Darken/lighten text color or add a solid/gradient scrim behind text over imagery.`,
      });
    }

    return defects;
  },
};

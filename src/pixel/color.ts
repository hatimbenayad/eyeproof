import type { RGB } from '../types/pixel.js';

export interface ParsedRGBA extends RGB {
  readonly a: number;
}

const RGB_RE =
  /rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*(?:[,/]\s*([\d.]+)\s*)?\)/i;

export function parseCssRgb(css: string): ParsedRGBA | null {
  const trimmed = css.trim().toLowerCase();
  if (trimmed === 'transparent') {
    return { r: 0, g: 0, b: 0, a: 0 };
  }
  const m = RGB_RE.exec(trimmed);
  if (!m) return null;
  const r = Math.min(255, Math.max(0, Math.round(Number.parseFloat(m[1] ?? '0'))));
  const g = Math.min(255, Math.max(0, Math.round(Number.parseFloat(m[2] ?? '0'))));
  const b = Math.min(255, Math.max(0, Math.round(Number.parseFloat(m[3] ?? '0'))));
  const a = m[4] !== undefined ? Math.min(1, Math.max(0, Number.parseFloat(m[4]))) : 1;
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b) || !Number.isFinite(a)) {
    return null;
  }
  return { r, g, b, a };
}

export function rgbToHex(rgb: RGB): string {
  const toHex = (v: number): string =>
    Math.min(255, Math.max(0, Math.round(v)))
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(rgb.r)}${toHex(rgb.g)}${toHex(rgb.b)}`;
}

export function rgbDistance(a: RGB, b: RGB): number {
  const dr = a.r - b.r;
  const dg = a.g - b.g;
  const db = a.b - b.b;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

function linearizeChannel(channel255: number): number {
  const c = Math.min(1, Math.max(0, channel255 / 255));
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/**
 * Exact WCAG 2.1 relative luminance using the 0.04045 sRGB linearization threshold.
 */
export function relativeLuminance(rgb: RGB): number {
  const r = linearizeChannel(rgb.r);
  const g = linearizeChannel(rgb.g);
  const b = linearizeChannel(rgb.b);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(l1: number, l2: number): number {
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0] ?? 0;
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.floor((sorted.length - 1) * p)),
  );
  return sorted[idx] ?? 0;
}

export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return percentile(sorted, 0.5);
}

export function medianRgb(pixels: readonly RGB[]): RGB {
  if (pixels.length === 0) return { r: 255, g: 255, b: 255 };
  const rs = pixels.map((p) => p.r).sort((a, b) => a - b);
  const gs = pixels.map((p) => p.g).sort((a, b) => a - b);
  const bs = pixels.map((p) => p.b).sort((a, b) => a - b);
  return {
    r: percentile(rs, 0.5),
    g: percentile(gs, 0.5),
    b: percentile(bs, 0.5),
  };
}

/**
 * Deterministic 256-bin 1D Otsu thresholding over normalized [0, 1] luminances.
 */
export function otsuThreshold(luminances: readonly number[]): number {
  if (luminances.length === 0) return 0.5;

  const bins = 256;
  const hist = new Uint32Array(bins);
  for (const lum of luminances) {
    const idx = Math.min(bins - 1, Math.max(0, Math.round(lum * (bins - 1))));
    hist[idx] = (hist[idx] ?? 0) + 1;
  }

  const total = luminances.length;
  let sumAll = 0;
  for (let i = 0; i < bins; i++) {
    sumAll += i * (hist[i] ?? 0);
  }

  let sumB = 0;
  let wB = 0;
  let maxVariance = -1;
  let bestBinSum = 0;
  let bestBinCount = 0;

  for (let t = 0; t < bins; t++) {
    wB += hist[t] ?? 0;
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;

    sumB += t * (hist[t] ?? 0);
    const mB = sumB / wB;
    const mF = (sumAll - sumB) / wF;
    const diff = mB - mF;
    const betweenVariance = wB * wF * diff * diff;

    if (betweenVariance > maxVariance + 1e-12) {
      maxVariance = betweenVariance;
      bestBinSum = t;
      bestBinCount = 1;
    } else if (Math.abs(betweenVariance - maxVariance) <= 1e-12) {
      bestBinSum += t;
      bestBinCount += 1;
    }
  }

  const bestBin = bestBinCount > 0 ? bestBinSum / bestBinCount : 128;
  return bestBin / (bins - 1);
}

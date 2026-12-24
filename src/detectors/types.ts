import type { PixelSurface } from '../types/pixel.js';
import type {
  BoundingBox,
  Defect,
  DetectorName,
  LintProfile,
  ViewportSpec,
} from '../types/report.js';
import type { DomSnapshot, ElementNode } from '../types/snapshot.js';

export interface DetectorContext {
  readonly viewport: ViewportSpec;
  readonly snapshot: DomSnapshot;
  readonly surface: PixelSurface;
  readonly profile?: LintProfile | undefined;
}

export type RawDefect = Omit<Defect, 'id'>;

export interface Detector {
  readonly name: DetectorName;
  readonly description: string;
  run(ctx: DetectorContext): RawDefect[];
}

export function isElementIgnored(
  el: ElementNode,
  detector: DetectorName,
): boolean {
  if (el.ignoredDetectors.length === 0) {
    return false;
  }
  return (
    el.ignoredDetectors.includes('all') ||
    el.ignoredDetectors.includes(detector)
  );
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function roundBox(box: BoundingBox): BoundingBox {
  return {
    x: round2(box.x),
    y: round2(box.y),
    width: round2(Math.max(0, box.width)),
    height: round2(Math.max(0, box.height)),
  };
}

export function intersectBoxes(
  a: BoundingBox,
  b: BoundingBox,
): BoundingBox | null {
  const left = Math.max(a.x, b.x);
  const top = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.width, b.x + b.width);
  const bottom = Math.min(a.y + a.height, b.y + b.height);
  const width = right - left;
  const height = bottom - top;
  if (width <= 0 || height <= 0) {
    return null;
  }
  return { x: left, y: top, width, height };
}

export function unionBoxes(boxes: readonly BoundingBox[]): BoundingBox | null {
  if (boxes.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const b of boxes) {
    if (b.x < minX) minX = b.x;
    if (b.y < minY) minY = b.y;
    if (b.x + b.width > maxX) maxX = b.x + b.width;
    if (b.y + b.height > maxY) maxY = b.y + b.height;
  }
  if (!Number.isFinite(minX)) return null;
  return {
    x: minX,
    y: minY,
    width: Math.max(0, maxX - minX),
    height: Math.max(0, maxY - minY),
  };
}

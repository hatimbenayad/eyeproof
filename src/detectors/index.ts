import type { ViewportCapture } from '../capture/page-capture.js';
import type { Defect, DetectorName, LintProfile } from '../types/report.js';
import { elementOverlapDetector } from './element-overlap.js';
import { horizontalOverflowDetector } from './horizontal-overflow.js';
import { imageIntegrityDetector } from './image-integrity.js';
import { renderedContrastDetector } from './rendered-contrast.js';
import { textClippingDetector } from './text-clipping.js';
import type { Detector, RawDefect } from './types.js';

export type { Detector, DetectorContext, RawDefect } from './types.js';
export { elementOverlapDetector } from './element-overlap.js';
export { horizontalOverflowDetector } from './horizontal-overflow.js';
export { imageIntegrityDetector } from './image-integrity.js';
export { renderedContrastDetector } from './rendered-contrast.js';
export { textClippingDetector } from './text-clipping.js';

const DETECTOR_REGISTRY = new Map<DetectorName, Detector>([
  [horizontalOverflowDetector.name, horizontalOverflowDetector],
  [elementOverlapDetector.name, elementOverlapDetector],
  [imageIntegrityDetector.name, imageIntegrityDetector],
  [textClippingDetector.name, textClippingDetector],
  [renderedContrastDetector.name, renderedContrastDetector],
]);

export function registerDetector(detector: Detector): void {
  DETECTOR_REGISTRY.set(detector.name, detector);
}

export function getRegisteredDetectors(
  names?: readonly DetectorName[],
): Detector[] {
  if (!names || names.length === 0) {
    return Array.from(DETECTOR_REGISTRY.values());
  }
  const result: Detector[] = [];
  for (const name of names) {
    const det = DETECTOR_REGISTRY.get(name);
    if (!det) {
      throw new Error(`Detector "${name}" is not registered.`);
    }
    result.push(det);
  }
  return result;
}

/**
 * Deterministically sorts defects per CONSTITUTION.md §2.4:
 * (viewport order, severity desc, detector name, boundingBox.y, boundingBox.x, selector)
 * and assigns sequential EP-001..EP-N identifiers.
 */
export function assignDefectIds(
  rawDefects: readonly RawDefect[],
  viewportOrder: readonly string[],
): Defect[] {
  const vpRank = new Map<string, number>();
  viewportOrder.forEach((name, i) => vpRank.set(name, i));

  const sorted = [...rawDefects].sort((a, b) => {
    const vpDiff = (vpRank.get(a.viewport) ?? 999) - (vpRank.get(b.viewport) ?? 999);
    if (vpDiff !== 0) return vpDiff;

    const sevDiff =
      (a.severity === 'error' ? 0 : 1) - (b.severity === 'error' ? 0 : 1);
    if (sevDiff !== 0) return sevDiff;

    const detDiff = a.detector.localeCompare(b.detector);
    if (detDiff !== 0) return detDiff;

    const yDiff = a.boundingBox.y - b.boundingBox.y;
    if (Math.abs(yDiff) > 0.5) return yDiff;

    const xDiff = a.boundingBox.x - b.boundingBox.x;
    if (Math.abs(xDiff) > 0.5) return xDiff;

    return a.selector.localeCompare(b.selector);
  });

  return sorted.map((d, idx) => ({
    ...d,
    id: `EP-${String(idx + 1).padStart(3, '0')}`,
  }));
}

export function runDetectors(
  captures: readonly ViewportCapture[],
  detectorNames?: readonly DetectorName[],
  profile: LintProfile = 'balanced',
): Defect[] {
  const detectors = getRegisteredDetectors(detectorNames);
  const raw: RawDefect[] = [];

  for (const capture of captures) {
    for (const detector of detectors) {
      const found = detector.run({
        viewport: capture.viewport,
        snapshot: capture.snapshot,
        surface: capture.surface,
        profile,
      });
      raw.push(...found);
    }
  }

  return assignDefectIds(
    raw,
    captures.map((c) => c.viewport.name),
  );
}

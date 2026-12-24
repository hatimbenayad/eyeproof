import type { ElementNode } from '../types/snapshot.js';
import {
  type Detector,
  type DetectorContext,
  type RawDefect,
  isElementIgnored,
  round2,
  roundBox,
} from './types.js';

const ROOT_CLIP_VALUES = new Set(['hidden', 'clip']);
const ANCESTOR_CONTAIN_VALUES = new Set(['hidden', 'clip', 'scroll', 'auto']);
const SUBPIXEL_TOLERANCE_PX = 1;
const MAX_CULPRITS_PER_VIEWPORT = 10;

function isContainedByClippingAncestor(
  el: ElementNode,
  byIndex: ReadonlyMap<number, ElementNode>,
  viewportWidth: number,
): boolean {
  for (const ancIdx of el.ancestorIndices) {
    const anc = byIndex.get(ancIdx);
    if (!anc) continue;
    if (
      ANCESTOR_CONTAIN_VALUES.has(anc.style.overflowX) &&
      anc.rect.x + anc.rect.width <= viewportWidth + SUBPIXEL_TOLERANCE_PX
    ) {
      return true;
    }
  }
  return false;
}

export const horizontalOverflowDetector: Detector = {
  name: 'horizontal-overflow',
  description:
    'Detects horizontal scroll leaks (scrollWidth > clientWidth) and pinpoints offending DOM elements protruding past the viewport edge.',

  run(ctx: DetectorContext): RawDefect[] {
    const { snapshot, viewport } = ctx;

    // If html or body explicitly clips horizontal overflow, no scrollbar leak exists
    if (
      ROOT_CLIP_VALUES.has(snapshot.htmlOverflowX) ||
      ROOT_CLIP_VALUES.has(snapshot.bodyOverflowX)
    ) {
      return [];
    }

    const viewportWidth = snapshot.documentClientWidth || snapshot.viewportWidth;
    const scrollWidth = Math.max(
      snapshot.documentScrollWidth,
      snapshot.bodyScrollWidth,
    );
    const pageOverflowPx = scrollWidth - viewportWidth;

    if (pageOverflowPx <= SUBPIXEL_TOLERANCE_PX) {
      return [];
    }

    const byIndex = new Map<number, ElementNode>();
    for (const el of snapshot.elements) {
      byIndex.set(el.index, el);
    }

    const candidates: ElementNode[] = [];
    for (const el of snapshot.elements) {
      if (!el.isVisible || el.isSrOnly) continue;
      if (isElementIgnored(el, 'horizontal-overflow')) continue;

      const elRight = el.rect.x + el.rect.width;
      if (elRight <= viewportWidth + SUBPIXEL_TOLERANCE_PX) continue;

      if (isContainedByClippingAncestor(el, byIndex, viewportWidth)) continue;

      candidates.push(el);
    }

    // Minimal culprit pruning: drop any ancestor if a protruding descendant extends at least as far
    const pruned = candidates.filter((cand) => {
      const candRight = cand.rect.x + cand.rect.width;
      for (const other of candidates) {
        if (other.index === cand.index) continue;
        if (other.ancestorIndices.includes(cand.index)) {
          const otherRight = other.rect.x + other.rect.width;
          if (otherRight >= candRight - SUBPIXEL_TOLERANCE_PX) {
            return false;
          }
        }
      }
      return true;
    });

    // Sort by overflow magnitude descending and cap
    pruned.sort((a, b) => {
      const aOver = a.rect.x + a.rect.width - viewportWidth;
      const bOver = b.rect.x + b.rect.width - viewportWidth;
      return bOver - aOver;
    });

    const selected = pruned.slice(0, MAX_CULPRITS_PER_VIEWPORT);

    // Fallback: page overflows (e.g. margin-right or pseudo-element) with no isolated culprit
    if (selected.length === 0) {
      const roundedOverflow = round2(pageOverflowPx);
      const severity = roundedOverflow >= 4 ? 'error' : 'warning';
      return [
        {
          detector: 'horizontal-overflow',
          severity,
          viewport: viewport.name,
          selector: 'html',
          boundingBox: roundBox({
            x: Math.max(0, viewportWidth - 20),
            y: 0,
            width: Math.min(20, viewportWidth),
            height: Math.min(viewport.height, 200),
          }),
          message: `Document overflows viewport horizontally by ${roundedOverflow}px (${Math.round(scrollWidth)}px > ${viewportWidth}px).`,
          metrics: {
            viewportWidth,
            documentScrollWidth: round2(scrollWidth),
            elementRight: round2(scrollWidth),
            overflowPx: roundedOverflow,
          },
          fixHint: `Document protrudes ${roundedOverflow}px past the ${viewportWidth}px viewport edge. Inspect margins, pseudo-elements, or elements exceeding 100% width and constrain with max-width: 100% or overflow-x: auto.`,
        },
      ];
    }

    return selected.map((el): RawDefect => {
      const elementRight = el.rect.x + el.rect.width;
      const overflowPx = round2(elementRight - viewportWidth);
      const severity = overflowPx >= 4 ? 'error' : 'warning';

      return {
        detector: 'horizontal-overflow',
        severity,
        viewport: viewport.name,
        selector: el.selector,
        boundingBox: roundBox({
          x: Math.max(0, el.rect.x),
          y: Math.max(0, el.rect.y),
          width: Math.min(el.rect.width, Math.max(4, viewportWidth - Math.max(0, el.rect.x))),
          height: el.rect.height,
        }),
        message: `Element ${el.selector} protrudes ${overflowPx}px past the ${viewportWidth}px viewport edge.`,
        metrics: {
          viewportWidth,
          documentScrollWidth: round2(scrollWidth),
          elementRight: round2(elementRight),
          overflowPx,
        },
        fixHint: `Element protrudes ${overflowPx}px past the ${viewportWidth}px viewport edge. Replace fixed width/min-width with max-width: 100%, enable flex-wrap: wrap, or wrap overflowing content in an overflow-x: auto container.`,
      };
    });
  },
};

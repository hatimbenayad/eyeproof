import { getPixelAt } from '../pixel/codec.js';
import { medianRgb, parseCssRgb, rgbDistance } from '../pixel/color.js';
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

const CLIP_OVERFLOW_VALUES = new Set(['hidden', 'clip']);
const FORM_CONTROL_TAGS = new Set(['input', 'textarea', 'select', 'option']);
const MIN_OVERFLOW_PX = 2;
const STRONG_OVERFLOW_PX = 8;

type ClipEdge = 'right' | 'bottom' | 'left' | 'top';

function sampleStripInkPixels(
  surface: PixelSurface,
  clipBox: BoundingBox,
  edge: ClipEdge,
  textColor: RGB,
): number {
  const x0 = Math.max(0, Math.floor(clipBox.x));
  const y0 = Math.max(0, Math.floor(clipBox.y));
  const x1 = Math.min(surface.width - 1, Math.floor(clipBox.x + clipBox.width - 1));
  const y1 = Math.min(surface.height - 1, Math.floor(clipBox.y + clipBox.height - 1));

  if (x1 <= x0 + 2 || y1 <= y0 + 2) {
    return 0;
  }

  // Estimate local container background from the opposite (non-clipped) interior edge
  const bgSamples: RGB[] = [];
  if (edge === 'right' || edge === 'left') {
    const sampleX = edge === 'right' ? Math.min(x1, x0 + 2) : Math.max(x0, x1 - 2);
    for (let y = y0 + 1; y < y1; y += 2) {
      const px = getPixelAt(surface, sampleX, y);
      if (px) bgSamples.push(px);
    }
  } else {
    const sampleY = edge === 'bottom' ? Math.min(y1, y0 + 2) : Math.max(y0, y1 - 2);
    for (let x = x0 + 1; x < x1; x += 2) {
      const px = getPixelAt(surface, x, sampleY);
      if (px) bgSamples.push(px);
    }
  }

  const bgRgb = medianRgb(bgSamples);
  const textToBgDist = rgbDistance(textColor, bgRgb);

  let inkCount = 0;
  const checkPixel = (x: number, y: number): void => {
    const px = getPixelAt(surface, x, y);
    if (!px) return;
    const distBg = rgbDistance(px, bgRgb);
    if (distBg <= 30) return;
    if (textToBgDist > 35) {
      const distText = rgbDistance(px, textColor);
      if (distText >= distBg * 1.35) return;
    }
    inkCount++;
  };

  if (edge === 'right') {
    for (let y = y0; y <= y1; y++) {
      checkPixel(x1 - 1, y);
      checkPixel(x1, y);
    }
  } else if (edge === 'left') {
    for (let y = y0; y <= y1; y++) {
      checkPixel(x0, y);
      checkPixel(x0 + 1, y);
    }
  } else if (edge === 'bottom') {
    for (let x = x0; x <= x1; x++) {
      checkPixel(x, y1 - 1);
      checkPixel(x, y1);
    }
  } else {
    for (let x = x0; x <= x1; x++) {
      checkPixel(x, y0);
      checkPixel(x, y0 + 1);
    }
  }

  return inkCount;
}

export const textClippingDetector: Detector = {
  name: 'text-clipping',
  description:
    'Detects text overflowing or clipped by overflow: hidden/clip, fixed heights/widths, or parent bounds, cross-verified with local rendered edge pixels.',

  run(ctx: DetectorContext): RawDefect[] {
    const { snapshot, surface, viewport } = ctx;
    const defects: RawDefect[] = [];
    const flaggedIndices = new Set<number>();

    for (const el of snapshot.elements) {
      if (!el.isVisible || el.isSrOnly || el.occludedByModal) continue;
      if (FORM_CONTROL_TAGS.has(el.tagName)) continue;
      if (el.directText.length === 0) continue;
      if (isElementIgnored(el, 'text-clipping')) continue;

      const isSelfClipX = CLIP_OVERFLOW_VALUES.has(el.style.overflowX);
      const isSelfClipY = CLIP_OVERFLOW_VALUES.has(el.style.overflowY);

      const selfOverflowX =
        isSelfClipX && el.clientWidth > 0 ? el.scrollWidth - el.clientWidth : 0;
      const selfOverflowY =
        isSelfClipY && el.clientHeight > 0 ? el.scrollHeight - el.clientHeight : 0;

      // Ancestor-clipping signal via unclipped text Range protrusion
      let ancOverflowRight = 0;
      let ancOverflowBottom = 0;
      let ancOverflowLeft = 0;
      let ancOverflowTop = 0;

      if (el.directText.length > 0 && el.unclippedTextRect && el.nearestClipAncestorRect) {
        const raw = el.unclippedTextRect;
        const anc = el.nearestClipAncestorRect;
        if (
          el.nearestClipAncestorOverflowX &&
          CLIP_OVERFLOW_VALUES.has(el.nearestClipAncestorOverflowX)
        ) {
          ancOverflowRight = Math.max(0, raw.x + raw.width - (anc.x + anc.width));
          ancOverflowLeft = Math.max(0, anc.x - raw.x);
        }
        if (
          el.nearestClipAncestorOverflowY &&
          CLIP_OVERFLOW_VALUES.has(el.nearestClipAncestorOverflowY)
        ) {
          ancOverflowBottom = Math.max(0, raw.y + raw.height - (anc.y + anc.height));
          ancOverflowTop = Math.max(0, anc.y - raw.y);
        }
      }

      const overflowX = Math.max(selfOverflowX, ancOverflowRight, ancOverflowLeft);
      const overflowY = Math.max(selfOverflowY, ancOverflowBottom, ancOverflowTop);

      if (overflowX <= MIN_OVERFLOW_PX && overflowY <= MIN_OVERFLOW_PX) {
        continue;
      }

      // Exclusion 1: Intentional single-line ellipsis (horizontal-only clip)
      const isIntentionalEllipsis =
        el.style.textOverflow === 'ellipsis' &&
        el.style.whiteSpace === 'nowrap' &&
        overflowY <= MIN_OVERFLOW_PX;
      if (isIntentionalEllipsis) continue;

      // Exclusion 2: Intentional multi-line -webkit-line-clamp / line-clamp (vertical-only clip)
      const isIntentionalLineClamp =
        el.style.webkitLineClamp > 0 && overflowX <= MIN_OVERFLOW_PX;
      if (isIntentionalLineClamp) continue;

      // Skip wrapper containers that only wrap child elements when no direct text is present
      // and a child will report the clip (unless the wrapper itself is the self-clipping box)
      if (el.directText.length === 0 && !isSelfClipX && !isSelfClipY) {
        continue;
      }

      // Deduplicate if parent clipping container already flagged
      if (el.parentIndex !== null && flaggedIndices.has(el.parentIndex)) {
        continue;
      }

      const clippedEdges: ClipEdge[] = [];
      if (selfOverflowX > MIN_OVERFLOW_PX || ancOverflowRight > MIN_OVERFLOW_PX) {
        clippedEdges.push('right');
      }
      if (ancOverflowLeft > MIN_OVERFLOW_PX) {
        clippedEdges.push('left');
      }
      if (selfOverflowY > MIN_OVERFLOW_PX || ancOverflowBottom > MIN_OVERFLOW_PX) {
        clippedEdges.push('bottom');
      }
      if (ancOverflowTop > MIN_OVERFLOW_PX) {
        clippedEdges.push('top');
      }

      const maxOverflow = Math.max(overflowX, overflowY);

      // Compute interior clip box inset past CSS borders so borders aren't mistaken for text ink
      const baseBox = el.effectiveClipRect ?? el.rect;
      const borderInsetBox: BoundingBox = {
        x: baseBox.x + el.border.left + (el.border.left > 0 ? 1 : 0),
        y: baseBox.y + el.border.top + (el.border.top > 0 ? 1 : 0),
        width: Math.max(
          0,
          baseBox.width -
            el.border.left -
            el.border.right -
            (el.border.left > 0 ? 1 : 0) -
            (el.border.right > 0 ? 1 : 0),
        ),
        height: Math.max(
          0,
          baseBox.height -
            el.border.top -
            el.border.bottom -
            (el.border.top > 0 ? 1 : 0) -
            (el.border.bottom > 0 ? 1 : 0),
        ),
      };

      const parsedColor = parseCssRgb(el.style.color) ?? { r: 15, g: 23, b: 42 };
      let edgeInkPixels = 0;
      for (const edge of clippedEdges) {
        edgeInkPixels += sampleStripInkPixels(
          surface,
          borderInsetBox,
          edge,
          parsedColor,
        );
      }

      const pixelConfirmed = edgeInkPixels >= 3;

      // Borderline overflow (2..8px) requires rendered pixel confirmation
      if (maxOverflow <= STRONG_OVERFLOW_PX && !pixelConfirmed) {
        continue;
      }

      flaggedIndices.add(el.index);

      const severity =
        maxOverflow > STRONG_OVERFLOW_PX || edgeInkPixels >= 6
          ? 'error'
          : 'warning';

      defects.push({
        detector: 'text-clipping',
        severity,
        viewport: viewport.name,
        selector: el.selector,
        boundingBox: roundBox(baseBox),
        message: `Text in ${el.selector} is clipped on ${clippedEdges.join(', ')} edge(s) by ${Math.round(maxOverflow)}px.`,
        metrics: {
          clippedEdges,
          overflowXPx: round2(overflowX),
          overflowYPx: round2(overflowY),
          scrollWidth: el.scrollWidth,
          clientWidth: el.clientWidth,
          scrollHeight: el.scrollHeight,
          clientHeight: el.clientHeight,
          edgeInkPixels,
          pixelConfirmed,
        },
        fixHint: `Text is clipped on ${clippedEdges.join(', ')} edge(s) by ${Math.round(maxOverflow)}px. Remove fixed height/width, switch to min-height, allow wrapping (white-space: normal; overflow-wrap: anywhere), or add intentional text-overflow: ellipsis.`,
      });
    }

    return defects;
  },
};

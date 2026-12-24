import type { BoundingBox } from '../types/report.js';
import type { ElementNode } from '../types/snapshot.js';
import {
  type Detector,
  type DetectorContext,
  type RawDefect,
  intersectBoxes,
  isElementIgnored,
  round2,
  roundBox,
  unionBoxes,
} from './types.js';

const MEDIA_TAGS = new Set(['img', 'video', 'canvas', 'iframe']);
const INPUT_TAGS = new Set(['input', 'textarea']);
const MIN_OVERLAP_DIM_PX = 4;
const MIN_OVERLAP_RATIO = 0.08;
const MIN_LARGE_OVERLAP_AREA = 120;

interface OverlapCandidate {
  readonly node: ElementNode;
  readonly colRect: BoundingBox;
  readonly visualRect: BoundingBox;
  readonly isTextBearing: boolean;
  readonly isMedia: boolean;
  readonly isOpaquePinnedBar: boolean;
  readonly ancestorSet: ReadonlySet<number>;
}

function parseAlpha(cssColor: string): number {
  const rgbaMatch = /rgba?\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*(?:,\s*([\d.]+)\s*)?\)/i.exec(
    cssColor,
  );
  if (!rgbaMatch) {
    return cssColor === 'transparent' ? 0 : 1;
  }
  if (rgbaMatch[1] === undefined) {
    return 1;
  }
  const alpha = Number.parseFloat(rgbaMatch[1]);
  return Number.isFinite(alpha) ? alpha : 1;
}

function areaOf(b: BoundingBox): number {
  return Math.max(0, b.width) * Math.max(0, b.height);
}

function hasTextRectIntersection(
  aRects: readonly BoundingBox[],
  bRects: readonly BoundingBox[],
  minDim: number,
): boolean {
  for (const ra of aRects) {
    for (const rb of bRects) {
      const inter = intersectBoxes(ra, rb);
      if (inter && inter.width >= minDim && inter.height >= minDim) {
        return true;
      }
    }
  }
  return false;
}

function isHeroBackgroundImage(
  bgNode: ElementNode,
  otherNode: ElementNode,
  viewportWidth: number,
  viewportHeight: number,
): boolean {
  const isBgImg =
    bgNode.tagName === 'img' &&
    (bgNode.style.position === 'absolute' || bgNode.style.objectFit === 'cover');
  const isFullBleedCanvas =
    bgNode.tagName === 'canvas' &&
    (bgNode.style.position === 'absolute' ||
      bgNode.style.position === 'fixed' ||
      (bgNode.rect.width >= viewportWidth * 0.5 &&
        bgNode.rect.height >= viewportHeight * 0.5));

  if (!isBgImg && !isFullBleedCanvas) return false;

  const bgZ = bgNode.style.zIndex ?? 0;
  const otherZ = otherNode.style.zIndex ?? 0;
  if (bgZ < otherZ) return true;
  if (bgZ === otherZ && bgNode.paintOrder < otherNode.paintOrder) {
    return true;
  }
  return false;
}

function isCreativeDisplayOverMedia(
  a: OverlapCandidate,
  b: OverlapCandidate,
): boolean {
  const check = (text: OverlapCandidate, media: OverlapCandidate): boolean =>
    text.isTextBearing &&
    !text.node.isInteractive &&
    text.node.style.fontSize >= 36 &&
    media.isMedia;
  return check(a, b) || check(b, a);
}

function isInputIconAdornment(
  a: OverlapCandidate,
  b: OverlapCandidate,
): boolean {
  const check = (icon: OverlapCandidate, input: OverlapCandidate): boolean => {
    if (!INPUT_TAGS.has(input.node.tagName)) return false;
    if (icon.isTextBearing) return false;
    if (icon.node.tagName !== 'svg' && icon.node.tagName !== 'img') return false;
    return icon.colRect.width <= 32 && icon.colRect.height <= 32;
  };
  return check(a, b) || check(b, a);
}

function isCornerBadgeOnMedia(
  a: OverlapCandidate,
  b: OverlapCandidate,
): boolean {
  const check = (badge: OverlapCandidate, target: OverlapCandidate): boolean => {
    if (badge.node.style.position !== 'absolute') return false;
    if (!target.isMedia) return false;
    if (areaOf(badge.colRect) > 0.25 * areaOf(target.colRect)) return false;
    // Ensure badge does not cover text
    if (target.isTextBearing) return false;
    return true;
  };
  return check(a, b) || check(b, a);
}

export const elementOverlapDetector: Detector = {
  name: 'element-overlap',
  description:
    'Detects unintended bounding-box collisions between sibling or unrelated text, interactive, and media elements.',

  run(ctx: DetectorContext): RawDefect[] {
    const { snapshot, viewport } = ctx;
    const byIndex = new Map<number, ElementNode>();
    for (const el of snapshot.elements) {
      byIndex.set(el.index, el);
    }

    const candidates: OverlapCandidate[] = [];

    for (const el of snapshot.elements) {
      if (!el.isVisible || el.isSrOnly || el.occludedByModal) continue;
      if (el.ariaHidden || el.style.pointerEvents === 'none') continue;
      if (isElementIgnored(el, 'element-overlap')) continue;

      const visualRect = el.effectiveClipRect ?? el.rect;
      if (visualRect.width < MIN_OVERLAP_DIM_PX || visualRect.height < MIN_OVERLAP_DIM_PX) {
        continue;
      }

      const isTextBearing = el.directText.length > 0 && el.textRects.length > 0;
      const isMedia =
        MEDIA_TAGS.has(el.tagName) &&
        (el.tagName !== 'img' ||
          (el.image?.alt.trim().length ?? 0) > 0 ||
          el.ancestorIndices.some((idx) => byIndex.get(idx)?.isInteractive === true));

      const isOpaquePinnedBar =
        (el.style.position === 'fixed' || el.style.position === 'sticky') &&
        parseAlpha(el.style.backgroundColor) > 0.2;

      if (!isTextBearing && !el.isInteractive && !isMedia && !isOpaquePinnedBar) {
        continue;
      }

      let colRect: BoundingBox;
      if (el.isInteractive || isOpaquePinnedBar || isMedia) {
        colRect = visualRect;
      } else {
        const textUnion = unionBoxes(el.textRects);
        if (!textUnion || textUnion.width < MIN_OVERLAP_DIM_PX || textUnion.height < MIN_OVERLAP_DIM_PX) {
          continue;
        }
        colRect = textUnion;
      }

      candidates.push({
        node: el,
        colRect,
        visualRect,
        isTextBearing,
        isMedia,
        isOpaquePinnedBar,
        ancestorSet: new Set(el.ancestorIndices),
      });
    }

    // Sweep-line sort by colRect.x ascending
    candidates.sort((a, b) => a.colRect.x - b.colRect.x);

    const defects: RawDefect[] = [];
    const seenPairs = new Set<string>();

    for (let i = 0; i < candidates.length; i++) {
      const a = candidates[i];
      if (!a) continue;
      const aRight = a.colRect.x + a.colRect.width;

      for (let j = i + 1; j < candidates.length; j++) {
        const b = candidates[j];
        if (!b) continue;

        // Sweep-line pruning: no remaining element can overlap A by >= 4px horizontally
        if (b.colRect.x >= aRight - MIN_OVERLAP_DIM_PX) {
          break;
        }

        // Exclusion 1: Ancestor-descendant containment
        if (a.ancestorSet.has(b.node.index) || b.ancestorSet.has(a.node.index)) {
          continue;
        }

        // Exclusion 3: Active modal / floating overlay isolation
        if (a.node.isInActiveModal !== b.node.isInActiveModal) continue;
        if (a.node.isFloatingOverlay !== b.node.isFloatingOverlay) continue;

        // Exclusion 7: Hero background image or full-bleed <canvas> behind text/interactive content
        if (
          isHeroBackgroundImage(
            a.node,
            b.node,
            viewport.width,
            viewport.height,
          ) ||
          isHeroBackgroundImage(
            b.node,
            a.node,
            viewport.width,
            viewport.height,
          )
        ) {
          continue;
        }

        // Creative profile: allow non-interactive editorial display headings (>= 36px) overlapping media
        if (
          ctx.profile === 'creative' &&
          isCreativeDisplayOverMedia(a, b)
        ) {
          continue;
        }

        // Exclusion 4: Small icon adornment inside input padding
        if (isInputIconAdornment(a, b)) continue;

        // Exclusion 5: Small absolute badge anchored on corner of media
        if (isCornerBadgeOnMedia(a, b)) continue;

        const inter = intersectBoxes(a.colRect, b.colRect);
        if (!inter) continue;
        if (inter.width < MIN_OVERLAP_DIM_PX || inter.height < MIN_OVERLAP_DIM_PX) {
          continue;
        }

        // Exclusion 6: For two pure text blocks (neither is interactive or opaque pinned bar),
        // require actual tightened text Range rect intersection
        if (
          a.isTextBearing &&
          b.isTextBearing &&
          !a.node.isInteractive &&
          !b.node.isInteractive &&
          !a.isOpaquePinnedBar &&
          !b.isOpaquePinnedBar
        ) {
          const minDim = a.node.parentIndex === b.node.parentIndex ? 4 : 2;
          if (!hasTextRectIntersection(a.node.textRects, b.node.textRects, minDim)) {
            continue;
          }
        }

        const interArea = areaOf(inter);
        const minArea = Math.min(areaOf(a.colRect), areaOf(b.colRect));
        if (minArea <= 0) continue;

        const overlapRatio = interArea / minArea;
        if (overlapRatio < MIN_OVERLAP_RATIO && interArea < MIN_LARGE_OVERLAP_AREA) {
          continue;
        }

        // Canonical pair ordering by paintOrder (tie-break by selector)
        const [first, second] =
          a.node.paintOrder <= b.node.paintOrder ? [a, b] : [b, a];
        const pairKey = `${first.node.index}:${second.node.index}`;
        if (seenPairs.has(pairKey)) continue;
        seenPairs.add(pairKey);

        const severity =
          overlapRatio >= 0.15 ||
          (first.isTextBearing && second.isTextBearing) ||
          (first.node.isInteractive && second.node.isInteractive)
            ? 'error'
            : 'warning';

        const overlapWidthPx = round2(inter.width);
        const overlapHeightPx = round2(inter.height);
        const overlapAreaPx2 = round2(interArea);
        const roundedRatio = round2(overlapRatio);

        defects.push({
          detector: 'element-overlap',
          severity,
          viewport: viewport.name,
          selector: first.node.selector,
          boundingBox: roundBox(first.visualRect),
          secondarySelector: second.node.selector,
          secondaryBoundingBox: roundBox(second.visualRect),
          message: `Element ${first.node.selector} overlaps with ${second.node.selector} by ${overlapWidthPx}x${overlapHeightPx}px (${Math.round(overlapRatio * 100)}%).`,
          metrics: {
            overlapWidthPx,
            overlapHeightPx,
            overlapAreaPx2,
            overlapRatio: roundedRatio,
            secondarySelector: second.node.selector,
          },
          fixHint: `Element overlaps with ${second.node.selector} by ${overlapWidthPx}x${overlapHeightPx}px (${Math.round(overlapRatio * 100)}%). Check absolute/fixed positioning, negative margins, fixed heights, or missing top padding below sticky headers.`,
        });
      }
    }

    return defects;
  },
};

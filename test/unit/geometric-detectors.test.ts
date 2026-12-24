import { describe, expect, it } from 'vitest';
import { elementOverlapDetector } from '../../src/detectors/element-overlap.js';
import { horizontalOverflowDetector } from '../../src/detectors/horizontal-overflow.js';
import { imageIntegrityDetector } from '../../src/detectors/image-integrity.js';
import { assignDefectIds } from '../../src/detectors/index.js';
import type { PixelSurface } from '../../src/types/pixel.js';
import type { BoundingBox, ViewportSpec } from '../../src/types/report.js';
import type { DomSnapshot, ElementNode } from '../../src/types/snapshot.js';

const DUMMY_SURFACE: PixelSurface = {
  width: 10,
  height: 10,
  channels: 4,
  data: new Uint8Array(10 * 10 * 4),
};

const DESKTOP: ViewportSpec = {
  name: 'desktop',
  width: 1440,
  height: 900,
  isMobile: false,
};

function makeEl(overrides: Partial<ElementNode> = {}): ElementNode {
  const rect: BoundingBox = overrides.rect ?? {
    x: 0,
    y: 0,
    width: 100,
    height: 40,
  };
  return {
    index: 0,
    parentIndex: null,
    ancestorIndices: [],
    tagName: 'div',
    role: null,
    selector: 'div.el',
    rect,
    effectiveClipRect: rect,
    nearestClipAncestorRect: null,
    nearestClipAncestorOverflowX: null,
    nearestClipAncestorOverflowY: null,
    clientWidth: rect.width,
    clientHeight: rect.height,
    scrollWidth: rect.width,
    scrollHeight: rect.height,
    padding: { top: 0, right: 0, bottom: 0, left: 0 },
    border: { top: 0, right: 0, bottom: 0, left: 0 },
    style: {
      display: 'block',
      visibility: 'visible',
      opacity: 1,
      overflowX: 'visible',
      overflowY: 'visible',
      textOverflow: 'clip',
      whiteSpace: 'normal',
      webkitLineClamp: 0,
      pointerEvents: 'auto',
      position: 'static',
      zIndex: null,
      color: 'rgb(15, 23, 42)',
      textFillColor: 'rgb(15, 23, 42)',
      backgroundColor: 'rgba(0, 0, 0, 0)',
      fontSize: 16,
      fontWeight: 400,
      lineHeight: 24,
      objectFit: 'fill',
      mixBlendMode: 'normal',
      clip: 'auto',
      clipPath: 'none',
    },
    effectiveOpacity: 1,
    isVisible: true,
    isSrOnly: false,
    isInteractive: false,
    isDisabled: false,
    ariaHidden: false,
    isInActiveModal: false,
    isFloatingOverlay: false,
    occludedByModal: false,
    ignoredDetectors: [],
    directText: '',
    hasTextContent: false,
    textRects: [],
    unclippedTextRect: null,
    paintOrder: 0,
    image: null,
    ...overrides,
  };
}

function makeSnapshot(overrides: Partial<DomSnapshot> = {}): DomSnapshot {
  return {
    url: 'http://127.0.0.1:4173/test.html',
    viewportWidth: 1440,
    viewportHeight: 900,
    documentClientWidth: 1440,
    documentScrollWidth: 1440,
    bodyScrollWidth: 1440,
    documentScrollHeight: 900,
    htmlOverflowX: 'visible',
    bodyOverflowX: 'visible',
    hasActiveModalBackdrop: false,
    elements: [],
    ...overrides,
  };
}

describe('horizontal-overflow detector (unit)', () => {
  it('ignores subpixel rounding <= 1px and root overflow-x: hidden', () => {
    const subpixel = makeSnapshot({ documentScrollWidth: 1440.8 });
    expect(
      horizontalOverflowDetector.run({
        viewport: DESKTOP,
        snapshot: subpixel,
        surface: DUMMY_SURFACE,
      }),
    ).toEqual([]);

    const hiddenRoot = makeSnapshot({
      documentScrollWidth: 1600,
      htmlOverflowX: 'hidden',
    });
    expect(
      horizontalOverflowDetector.run({
        viewport: DESKTOP,
        snapshot: hiddenRoot,
        surface: DUMMY_SURFACE,
      }),
    ).toEqual([]);
  });

  it('prunes ancestor wrappers in favor of leaf-most protruding elements', () => {
    const parent = makeEl({
      index: 0,
      selector: 'section.wrapper',
      rect: { x: 0, y: 0, width: 1600, height: 100 },
    });
    const child = makeEl({
      index: 1,
      parentIndex: 0,
      ancestorIndices: [0],
      selector: '#wide-card',
      rect: { x: 0, y: 10, width: 1600, height: 80 },
    });
    const snap = makeSnapshot({
      documentScrollWidth: 1600,
      elements: [parent, child],
    });
    const defects = horizontalOverflowDetector.run({
      viewport: DESKTOP,
      snapshot: snap,
      surface: DUMMY_SURFACE,
    });
    expect(defects).toHaveLength(1);
    expect(defects[0]?.selector).toBe('#wide-card');
    expect(defects[0]?.severity).toBe('error');
    expect(defects[0]?.metrics.overflowPx).toBe(160);
  });

  it('emits warning for subtle 1..4px leak and html fallback when no child protrudes', () => {
    const snap = makeSnapshot({
      documentScrollWidth: 1443,
      elements: [
        makeEl({
          index: 0,
          selector: 'div.normal',
          rect: { x: 0, y: 0, width: 1000, height: 50 },
        }),
      ],
    });
    const defects = horizontalOverflowDetector.run({
      viewport: DESKTOP,
      snapshot: snap,
      surface: DUMMY_SURFACE,
    });
    expect(defects).toHaveLength(1);
    expect(defects[0]?.selector).toBe('html');
    expect(defects[0]?.severity).toBe('warning');
  });
});

describe('element-overlap detector (unit)', () => {
  it('detects colliding sibling buttons and ignores ancestor-descendant & modal isolation', () => {
    const btnA = makeEl({
      index: 0,
      tagName: 'button',
      selector: '#btn-a',
      isInteractive: true,
      directText: 'Save',
      rect: { x: 20, y: 20, width: 120, height: 40 },
      textRects: [{ x: 40, y: 30, width: 40, height: 18 }],
      paintOrder: 1,
    });
    const btnB = makeEl({
      index: 1,
      tagName: 'button',
      selector: '#btn-b',
      isInteractive: true,
      directText: 'Cancel',
      rect: { x: 100, y: 20, width: 120, height: 40 },
      textRects: [{ x: 120, y: 30, width: 50, height: 18 }],
      paintOrder: 2,
    });
    const modalBtn = makeEl({
      index: 2,
      tagName: 'button',
      selector: '#modal-btn',
      isInteractive: true,
      isInActiveModal: true,
      directText: 'Confirm',
      rect: { x: 20, y: 20, width: 120, height: 40 },
      textRects: [{ x: 35, y: 30, width: 60, height: 18 }],
      paintOrder: 3,
    });

    const snap = makeSnapshot({ elements: [btnA, btnB, modalBtn] });
    const defects = elementOverlapDetector.run({
      viewport: DESKTOP,
      snapshot: snap,
      surface: DUMMY_SURFACE,
    });

    expect(defects).toHaveLength(1);
    expect(defects[0]?.selector).toBe('#btn-a');
    expect(defects[0]?.secondarySelector).toBe('#btn-b');
    expect(defects[0]?.severity).toBe('error');
  });
});

describe('image-integrity detector (unit)', () => {
  it('flags broken and distorted images while excluding object-fit: cover and asymmetric padding', () => {
    const broken = makeEl({
      index: 0,
      tagName: 'img',
      selector: '#broken',
      rect: { x: 0, y: 0, width: 200, height: 100 },
      image: {
        complete: true,
        naturalWidth: 0,
        naturalHeight: 0,
        currentSrc: '/404.png',
        alt: 'Missing',
        isSvgPreserveAspectRatioNone: false,
      },
    });
    const paddedClean = makeEl({
      index: 1,
      tagName: 'img',
      selector: '#padded-clean',
      // Outer box is 240x200, but 20px left+right padding makes content box 200x200 (1:1 natural!)
      rect: { x: 0, y: 120, width: 240, height: 200 },
      padding: { top: 0, right: 20, bottom: 0, left: 20 },
      image: {
        complete: true,
        naturalWidth: 200,
        naturalHeight: 200,
        currentSrc: '/avatar.png',
        alt: 'Padded',
        isSvgPreserveAspectRatioNone: false,
      },
    });
    const covered = makeEl({
      index: 2,
      tagName: 'img',
      selector: '#covered',
      rect: { x: 0, y: 340, width: 320, height: 100 },
      style: { ...makeEl().style, objectFit: 'cover' },
      image: {
        complete: true,
        naturalWidth: 300,
        naturalHeight: 400,
        currentSrc: '/portrait.png',
        alt: 'Covered',
        isSvgPreserveAspectRatioNone: false,
      },
    });

    const snap = makeSnapshot({ elements: [broken, paddedClean, covered] });
    const defects = imageIntegrityDetector.run({
      viewport: DESKTOP,
      snapshot: snap,
      surface: DUMMY_SURFACE,
    });

    expect(defects).toHaveLength(1);
    expect(defects[0]?.selector).toBe('#broken');
    expect(defects[0]?.severity).toBe('error');
  });

  it('assigns deterministic sequential EP-NNN IDs ordered by viewport, severity, detector, and coordinates', () => {
    const raw = [
      {
        detector: 'image-integrity' as const,
        severity: 'warning' as const,
        viewport: 'desktop',
        selector: '#b',
        boundingBox: { x: 10, y: 50, width: 100, height: 50 },
        message: 'warn',
        metrics: {},
        fixHint: 'fix',
      },
      {
        detector: 'horizontal-overflow' as const,
        severity: 'error' as const,
        viewport: 'mobile',
        selector: '#a',
        boundingBox: { x: 0, y: 20, width: 400, height: 40 },
        message: 'err',
        metrics: {},
        fixHint: 'fix',
      },
    ];
    const sorted = assignDefectIds(raw, ['mobile', 'desktop']);
    expect(sorted.map((d) => `${d.id}:${d.viewport}:${d.selector}`)).toEqual([
      'EP-001:mobile:#a',
      'EP-002:desktop:#b',
    ]);
  });
});

import {
  type Detector,
  type DetectorContext,
  type RawDefect,
  isElementIgnored,
  round2,
  roundBox,
} from './types.js';

const PRESERVED_OBJECT_FITS = new Set([
  'cover',
  'contain',
  'scale-down',
  'none',
]);
const MIN_TRACKING_SIZE_PX = 2;
const MIN_DISTORTION_NATURAL_PX = 16;
const WARN_DISTORTION_THRESHOLD = 0.15;
const ERROR_DISTORTION_THRESHOLD = 0.3;

export const imageIntegrityDetector: Detector = {
  name: 'image-integrity',
  description:
    'Detects broken images (naturalWidth === 0) and squashed or stretched images whose rendered aspect ratio diverges >15% from natural aspect ratio without object-fit: cover/contain.',

  run(ctx: DetectorContext): RawDefect[] {
    const { snapshot, viewport } = ctx;
    const defects: RawDefect[] = [];

    for (const el of snapshot.elements) {
      if (el.tagName !== 'img' || !el.image) continue;
      if (!el.isVisible || el.isSrOnly) continue;
      if (isElementIgnored(el, 'image-integrity')) continue;

      // Exclude 1x1 / 2x2 tracking pixels
      if (
        el.rect.width <= MIN_TRACKING_SIZE_PX &&
        el.rect.height <= MIN_TRACKING_SIZE_PX
      ) {
        continue;
      }

      const img = el.image;
      const box = roundBox(el.effectiveClipRect ?? el.rect);

      // Check A: Broken image
      if (!img.complete || img.naturalWidth === 0 || img.naturalHeight === 0) {
        defects.push({
          detector: 'image-integrity',
          severity: 'error',
          viewport: viewport.name,
          selector: el.selector,
          boundingBox: box,
          message: `Broken image ${el.selector}: naturalWidth=0 for "${img.currentSrc}".`,
          metrics: {
            kind: 'broken',
            src: img.currentSrc,
            complete: img.complete,
            naturalWidth: img.naturalWidth,
            naturalHeight: img.naturalHeight,
            renderedWidth: round2(el.rect.width),
            renderedHeight: round2(el.rect.height),
          },
          fixHint: `Image failed to load (naturalWidth=0) for src='${img.currentSrc}'. Verify the asset path, file existence, or server static mount.`,
        });
        continue;
      }

      // Check B: Aspect ratio distortion
      if (
        img.naturalWidth < MIN_DISTORTION_NATURAL_PX ||
        img.naturalHeight < MIN_DISTORTION_NATURAL_PX
      ) {
        continue;
      }

      if (PRESERVED_OBJECT_FITS.has(el.style.objectFit)) {
        continue;
      }

      if (img.isSvgPreserveAspectRatioNone) {
        continue;
      }

      const contentWidth =
        el.rect.width -
        el.padding.left -
        el.padding.right -
        el.border.left -
        el.border.right;
      const contentHeight =
        el.rect.height -
        el.padding.top -
        el.padding.bottom -
        el.border.top -
        el.border.bottom;

      if (contentWidth <= 0 || contentHeight <= 0) {
        continue;
      }

      const naturalRatio = img.naturalWidth / img.naturalHeight;
      const renderedRatio = contentWidth / contentHeight;
      const distortionRatio =
        Math.max(naturalRatio, renderedRatio) /
          Math.min(naturalRatio, renderedRatio) -
        1;

      if (distortionRatio <= WARN_DISTORTION_THRESHOLD) {
        continue;
      }

      const severity =
        distortionRatio > ERROR_DISTORTION_THRESHOLD ? 'error' : 'warning';
      const pct = Math.round(distortionRatio * 100);

      defects.push({
        detector: 'image-integrity',
        severity,
        viewport: viewport.name,
        selector: el.selector,
        boundingBox: box,
        message: `Image ${el.selector} aspect ratio distorted by ${pct}% (${img.naturalWidth}x${img.naturalHeight} rendered at ${Math.round(contentWidth)}x${Math.round(contentHeight)}).`,
        metrics: {
          kind: 'distorted',
          src: img.currentSrc,
          naturalWidth: img.naturalWidth,
          naturalHeight: img.naturalHeight,
          renderedWidth: round2(contentWidth),
          renderedHeight: round2(contentHeight),
          naturalAspectRatio: round2(naturalRatio),
          renderedAspectRatio: round2(renderedRatio),
          distortionRatio: round2(distortionRatio),
          objectFit: el.style.objectFit,
        },
        fixHint: `Image aspect ratio is distorted by ${pct}% (natural ${img.naturalWidth}x${img.naturalHeight} vs rendered ${Math.round(contentWidth)}x${Math.round(contentHeight)} with object-fit: ${el.style.objectFit}). Add object-fit: cover (or contain) or set height: auto.`,
      });
    }

    return defects;
  },
};

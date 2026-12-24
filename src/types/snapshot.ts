import type { BoundingBox } from './report.js';

export interface BoxEdges {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface ComputedStyleSnapshot {
  display: string;
  visibility: string;
  opacity: number;
  overflowX: string;
  overflowY: string;
  textOverflow: string;
  whiteSpace: string;
  webkitLineClamp: number;
  pointerEvents: string;
  position: string;
  zIndex: number | null;
  color: string;
  textFillColor: string;
  backgroundColor: string;
  fontSize: number;
  fontWeight: number;
  lineHeight: number;
  objectFit: string;
  mixBlendMode: string;
  clip: string;
  clipPath: string;
}

export interface ImageMetadata {
  complete: boolean;
  naturalWidth: number;
  naturalHeight: number;
  currentSrc: string;
  alt: string;
  isSvgPreserveAspectRatioNone: boolean;
}

export interface ElementNode {
  index: number;
  parentIndex: number | null;
  ancestorIndices: number[];
  tagName: string;
  role: string | null;
  selector: string;
  rect: BoundingBox;
  effectiveClipRect: BoundingBox | null;
  nearestClipAncestorRect: BoundingBox | null;
  nearestClipAncestorOverflowX: string | null;
  nearestClipAncestorOverflowY: string | null;
  clientWidth: number;
  clientHeight: number;
  scrollWidth: number;
  scrollHeight: number;
  padding: BoxEdges;
  border: BoxEdges;
  style: ComputedStyleSnapshot;
  effectiveOpacity: number;
  isVisible: boolean;
  isSrOnly: boolean;
  isInteractive: boolean;
  isDisabled: boolean;
  ariaHidden: boolean;
  isInActiveModal: boolean;
  isFloatingOverlay: boolean;
  occludedByModal: boolean;
  ignoredDetectors: string[];
  directText: string;
  hasTextContent: boolean;
  textRects: BoundingBox[];
  unclippedTextRect: BoundingBox | null;
  paintOrder: number;
  image: ImageMetadata | null;
}

export interface DomSnapshot {
  url: string;
  viewportWidth: number;
  viewportHeight: number;
  documentClientWidth: number;
  documentScrollWidth: number;
  bodyScrollWidth: number;
  documentScrollHeight: number;
  htmlOverflowX: string;
  bodyOverflowX: string;
  hasActiveModalBackdrop: boolean;
  elements: ElementNode[];
}

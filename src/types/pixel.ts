export interface RGB {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * Decoded raw RGBA pixel surface passed read-only to pixel/CV detectors.
 * Decouples all computer-vision logic from the underlying image library (sharp/pngjs).
 */
export interface PixelSurface {
  readonly width: number;
  readonly height: number;
  readonly channels: 4;
  readonly data: Uint8Array;
}

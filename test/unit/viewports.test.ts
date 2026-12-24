import { describe, expect, it } from 'vitest';
import {
  DEFAULT_VIEWPORTS,
  VIEWPORT_PRESETS,
  parseViewports,
} from '../../src/core/viewports.js';

describe('parseViewports', () => {
  it('returns canonical mobile, tablet, and desktop presets by default', () => {
    const specs = parseViewports(DEFAULT_VIEWPORTS);
    expect(specs).toEqual([
      { name: 'mobile', width: 390, height: 844, isMobile: true },
      { name: 'tablet', width: 768, height: 1024, isMobile: true },
      { name: 'desktop', width: 1440, height: 900, isMobile: false },
    ]);
    expect(VIEWPORT_PRESETS.mobile.width).toBe(390);
    expect(VIEWPORT_PRESETS.tablet.width).toBe(768);
    expect(VIEWPORT_PRESETS.desktop.width).toBe(1440);
  });

  it('parses custom WxH dimensions and mixes presets with custom sizes', () => {
    const specs = parseViewports('mobile, 1280x720, desktop');
    expect(specs).toEqual([
      { name: 'mobile', width: 390, height: 844, isMobile: true },
      { name: '1280x720', width: 1280, height: 720, isMobile: false },
      { name: 'desktop', width: 1440, height: 900, isMobile: false },
    ]);
  });

  it('marks custom viewports narrower than 768px as mobile and deduplicates entries', () => {
    const specs = parseViewports(['480x800', 'desktop', '480x800']);
    expect(specs).toEqual([
      { name: '480x800', width: 480, height: 800, isMobile: true },
      { name: 'desktop', width: 1440, height: 900, isMobile: false },
    ]);
  });

  it('throws descriptive errors for invalid preset names or out-of-range sizes', () => {
    expect(() => parseViewports('')).toThrow(/viewport/i);
    expect(() => parseViewports('ultrawide')).toThrow(/invalid viewport/i);
    expect(() => parseViewports('200x600')).toThrow(/out of range/i);
    expect(() => parseViewports('4000x900')).toThrow(/out of range/i);
    expect(() => parseViewports('1280x200')).toThrow(/out of range/i);
    expect(() => parseViewports('1280x5000')).toThrow(/out of range/i);
  });
});

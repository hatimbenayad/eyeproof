import type { ViewportSpec } from '../types/report.js';

export const VIEWPORT_PRESETS: Readonly<Record<'mobile' | 'tablet' | 'desktop', ViewportSpec>> = {
  mobile: { name: 'mobile', width: 390, height: 844, isMobile: true },
  tablet: { name: 'tablet', width: 768, height: 1024, isMobile: true },
  desktop: { name: 'desktop', width: 1440, height: 900, isMobile: false },
};

export const DEFAULT_VIEWPORTS: readonly string[] = ['mobile', 'tablet', 'desktop'];

const MIN_WIDTH = 320;
const MAX_WIDTH = 3840;
const MIN_HEIGHT = 320;
const MAX_HEIGHT = 4320;
const CUSTOM_VIEWPORT_RE = /^(\d+)x(\d+)$/i;

export function parseSingleViewport(raw: string): ViewportSpec {
  const token = raw.trim().toLowerCase();
  if (!token) {
    throw new Error('Invalid viewport: empty viewport specifier.');
  }

  if (token === 'mobile' || token === 'tablet' || token === 'desktop') {
    return { ...VIEWPORT_PRESETS[token] };
  }

  const match = CUSTOM_VIEWPORT_RE.exec(token);
  if (!match) {
    throw new Error(
      `Invalid viewport "${raw}". Expected preset (mobile, tablet, desktop) or <width>x<height> (e.g. 1280x720).`,
    );
  }

  const width = Number(match[1]);
  const height = Number(match[2]);

  if (width < MIN_WIDTH || width > MAX_WIDTH) {
    throw new Error(
      `Viewport width ${width} in "${raw}" is out of range (${MIN_WIDTH}..${MAX_WIDTH}).`,
    );
  }
  if (height < MIN_HEIGHT || height > MAX_HEIGHT) {
    throw new Error(
      `Viewport height ${height} in "${raw}" is out of range (${MIN_HEIGHT}..${MAX_HEIGHT}).`,
    );
  }

  return {
    name: `${width}x${height}`,
    width,
    height,
    isMobile: width < 768,
  };
}

export function parseViewports(
  input: string | readonly string[],
): ViewportSpec[] {
  const rawList =
    typeof input === 'string'
      ? input
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : input.map((s) => s.trim()).filter(Boolean);

  if (rawList.length === 0) {
    throw new Error('At least one viewport must be specified.');
  }

  const seen = new Set<string>();
  const specs: ViewportSpec[] = [];

  for (const item of rawList) {
    const spec = parseSingleViewport(item);
    if (!seen.has(spec.name)) {
      seen.add(spec.name);
      specs.push(spec);
    }
  }

  return specs;
}

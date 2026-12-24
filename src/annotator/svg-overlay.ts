import type { Defect, DetectorName } from '../types/report.js';

export const LEGEND_HEIGHT = 36;

export const DETECTOR_COLORS: Readonly<Record<DetectorName, string>> = {
  'horizontal-overflow': '#ff2d55',
  'element-overlap': '#ff9f0a',
  'image-integrity': '#bf5af2',
  'text-clipping': '#00d4ff',
  'rendered-contrast': '#30d158',
};

export interface AnnotationSvgOptions {
  readonly width: number;
  readonly height: number;
  readonly viewportName: string;
  readonly defects: readonly Defect[];
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

export function buildAnnotationSvg(options: AnnotationSvgOptions): string {
  const { width, height, viewportName, defects } = options;
  const totalHeight = height + LEGEND_HEIGHT;

  const errorCount = defects.filter((d) => d.severity === 'error').length;
  const warningCount = defects.length - errorCount;

  const presentDetectors = Array.from(
    new Set(defects.map((d) => d.detector)),
  );

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${totalHeight}" viewBox="0 0 ${width} ${totalHeight}">`,
  );

  // Legend bar at y = 0..LEGEND_HEIGHT
  parts.push(
    `<rect x="0" y="0" width="${width}" height="${LEGEND_HEIGHT}" fill="#0f172a" fill-opacity="0.94"/>`,
  );
  parts.push(
    `<line x1="0" y1="${LEGEND_HEIGHT - 0.5}" x2="${width}" y2="${LEGEND_HEIGHT - 0.5}" stroke="#334155" stroke-width="1"/>`,
  );

  const summaryText = `eyeproof | ${viewportName} (${width}x${height}) | ${errorCount} err, ${warningCount} warn`;
  parts.push(
    `<text x="12" y="23" fill="#f8fafc" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" font-size="13" font-weight="700">${escapeXml(summaryText)}</text>`,
  );

  // Compact detector swatches aligned from the right of the legend bar
  if (width >= 560 && presentDetectors.length > 0) {
    let cursorX = width - 12;
    for (let i = presentDetectors.length - 1; i >= 0; i--) {
      const det = presentDetectors[i];
      if (!det) continue;
      const color = DETECTOR_COLORS[det];
      const labelWidth = det.length * 7 + 22;
      cursorX -= labelWidth;
      if (cursorX < 340) break;
      parts.push(
        `<rect x="${cursorX}" y="12" width="10" height="10" rx="2" fill="${color}"/>`,
      );
      parts.push(
        `<text x="${cursorX + 14}" y="22" fill="#cbd5e1" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" font-size="11">${escapeXml(det)}</text>`,
      );
      cursorX -= 8;
    }
  }

  // Per-defect overlays shifted by +LEGEND_HEIGHT in y
  for (const defect of defects) {
    const color = DETECTOR_COLORS[defect.detector];
    const isWarning = defect.severity === 'warning';
    const dashAttr = isWarning ? ' stroke-dasharray="6,4"' : '';

    const bx = clamp(defect.boundingBox.x, 0, Math.max(0, width - 2));
    const by = clamp(defect.boundingBox.y, 0, Math.max(0, height - 2)) + LEGEND_HEIGHT;
    const bw = Math.max(2, Math.min(defect.boundingBox.width, width - bx));
    const bh = Math.max(2, Math.min(defect.boundingBox.height, totalHeight - by));

    // Secondary box for element-overlap
    if (defect.secondaryBoundingBox) {
      const sx = clamp(defect.secondaryBoundingBox.x, 0, Math.max(0, width - 2));
      const sy =
        clamp(defect.secondaryBoundingBox.y, 0, Math.max(0, height - 2)) +
        LEGEND_HEIGHT;
      const sw = Math.max(
        2,
        Math.min(defect.secondaryBoundingBox.width, width - sx),
      );
      const sh = Math.max(
        2,
        Math.min(defect.secondaryBoundingBox.height, totalHeight - sy),
      );
      parts.push(
        `<rect x="${sx}" y="${sy}" width="${sw}" height="${sh}" fill="${color}" fill-opacity="0.06" stroke="${color}" stroke-width="1.5" stroke-dasharray="4,3"/>`,
      );
    }

    // Primary bounding box
    parts.push(
      `<rect x="${bx}" y="${by}" width="${bw}" height="${bh}" fill="${color}" fill-opacity="0.12" stroke="${color}" stroke-width="2"${dashAttr}/>`,
    );

    // Solid pill badge with defect ID (clamped inside canvas)
    const badgeW = Math.max(48, defect.id.length * 7.5 + 12);
    const badgeH = 18;
    const badgeX = clamp(bx, 2, Math.max(2, width - badgeW - 2));
    const badgeY =
      by - badgeH - 2 >= LEGEND_HEIGHT + 2
        ? by - badgeH - 2
        : clamp(by + 2, LEGEND_HEIGHT + 2, totalHeight - badgeH - 2);

    parts.push(
      `<rect x="${badgeX}" y="${badgeY}" width="${badgeW}" height="${badgeH}" rx="4" fill="${color}"/>`,
    );
    parts.push(
      `<text x="${badgeX + 6}" y="${badgeY + 13}" fill="#0f172a" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" font-size="11" font-weight="700">${escapeXml(defect.id)}</text>`,
    );
  }

  parts.push('</svg>');
  return parts.join('\n');
}

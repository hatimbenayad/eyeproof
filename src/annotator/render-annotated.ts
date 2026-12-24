import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import type { ViewportCapture } from '../capture/page-capture.js';
import type { Defect } from '../types/report.js';
import { LEGEND_HEIGHT, buildAnnotationSvg } from './svg-overlay.js';

export async function renderAnnotatedPng(
  screenshotPng: Buffer,
  width: number,
  height: number,
  viewportName: string,
  defects: readonly Defect[],
): Promise<Buffer> {
  const svg = buildAnnotationSvg({
    width,
    height,
    viewportName,
    defects,
  });

  return await sharp(screenshotPng)
    .extend({
      top: LEGEND_HEIGHT,
      bottom: 0,
      left: 0,
      right: 0,
      background: { r: 15, g: 23, b: 42, alpha: 1 },
    })
    .composite([{ input: Buffer.from(svg), top: 0, left: 0 }])
    .png()
    .toBuffer();
}

export async function createThumbnailBase64(
  pngBuffer: Buffer,
  maxWidth = 800,
): Promise<string> {
  const resized = await sharp(pngBuffer)
    .resize({ width: maxWidth, withoutEnlargement: true })
    .png({ compressionLevel: 9 })
    .toBuffer();
  return resized.toString('base64');
}

export interface WriteArtifactsOptions {
  readonly alwaysAnnotate?: boolean | undefined;
}

export async function writeAnnotatedArtifacts(
  captures: readonly ViewportCapture[],
  defects: readonly Defect[],
  outDir: string,
  options: WriteArtifactsOptions = {},
): Promise<Map<string, string>> {
  const resolvedDir = path.resolve(outDir);
  await mkdir(resolvedDir, { recursive: true });

  const paths = new Map<string, string>();
  const alwaysAnnotate = options.alwaysAnnotate ?? false;

  await Promise.all(
    captures.map(async (capture) => {
      const vpDefects = defects.filter(
        (d) => d.viewport === capture.viewport.name,
      );
      if (vpDefects.length === 0 && !alwaysAnnotate) {
        return;
      }

      const annotatedPng = await renderAnnotatedPng(
        capture.screenshotPng,
        capture.surface.width,
        capture.surface.height,
        capture.viewport.name,
        vpDefects,
      );
      const outPath = path.join(
        resolvedDir,
        `${capture.viewport.name}-annotated.png`,
      );
      await writeFile(outPath, annotatedPng);
      paths.set(capture.viewport.name, outPath);
    }),
  );

  return paths;
}

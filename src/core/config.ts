import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import {
  DetectorNameSchema,
  FailOnLevelSchema,
  LintProfileSchema,
} from '../schemas/report.schema.js';
import type { Defect, DetectorName } from '../types/report.js';

export const RuleSeveritySchema = z.enum(['error', 'warning', 'off']);
export type RuleSeverity = z.infer<typeof RuleSeveritySchema>;

export const EyeproofConfigSchema = z
  .object({
    viewports: z.array(z.string().min(1)).optional(),
    detectors: z.array(DetectorNameSchema).optional(),
    profile: LintProfileSchema.optional(),
    failOn: FailOnLevelSchema.optional(),
    scrollSweep: z.boolean().optional(),
    fullPage: z.boolean().optional(),
    settleMs: z.number().int().min(0).optional(),
    timeoutMs: z.number().int().min(100).optional(),
    ignoreSelectors: z.array(z.string().min(1)).optional(),
    rules: z.record(DetectorNameSchema, RuleSeveritySchema).optional(),
  })
  .strict();

export type EyeproofConfig = z.infer<typeof EyeproofConfigSchema>;

export const DEFAULT_CONFIG_FILENAME = 'eyeproof.config.json';

export function loadEyeproofConfig(
  cwd: string = process.cwd(),
  explicitPath?: string,
): EyeproofConfig | null {
  const targetPath = explicitPath
    ? path.resolve(cwd, explicitPath)
    : path.join(cwd, DEFAULT_CONFIG_FILENAME);

  if (!existsSync(targetPath)) {
    if (explicitPath) {
      throw new Error(`Config file not found: "${targetPath}"`);
    }
    return null;
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(readFileSync(targetPath, 'utf8'));
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Failed to parse config "${targetPath}": ${msg}`);
  }

  return EyeproofConfigSchema.parse(parsedJson);
}

export function applyRuleOverrides(
  defects: readonly Defect[],
  rules?: Partial<Record<DetectorName, RuleSeverity>>,
): Defect[] {
  if (!rules) return [...defects];

  const out: Defect[] = [];
  for (const d of defects) {
    const override = rules[d.detector];
    if (override === 'off') continue;
    if (override === 'error' || override === 'warning') {
      out.push({ ...d, severity: override });
    } else {
      out.push(d);
    }
  }
  return out;
}

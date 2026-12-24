import { z } from 'zod';
import type { DetectorName, EyeproofReport } from '../types/report.js';

export const SCHEMA_VERSION = '0.1.0' as const;
export const TOOL_VERSION = '0.2.0' as const;

export const DETECTOR_NAMES: readonly DetectorName[] = [
  'horizontal-overflow',
  'element-overlap',
  'image-integrity',
  'text-clipping',
  'rendered-contrast',
] as const;

export const DetectorNameSchema = z.enum([
  'horizontal-overflow',
  'element-overlap',
  'image-integrity',
  'text-clipping',
  'rendered-contrast',
]);

export const SeveritySchema = z.enum(['error', 'warning']);

export const FailOnLevelSchema = z.enum(['error', 'warning', 'none']);

export const LintProfileSchema = z.enum(['strict', 'balanced', 'creative']);

export const BoundingBoxSchema = z
  .object({
    x: z.number().finite(),
    y: z.number().finite(),
    width: z.number().finite().nonnegative(),
    height: z.number().finite().nonnegative(),
  })
  .strict();

export const MetricValueSchema = z.union([
  z.number().finite(),
  z.string(),
  z.boolean(),
  z.array(z.string()),
  BoundingBoxSchema,
]);

export const DefectSchema = z
  .object({
    id: z.string().min(1),
    detector: DetectorNameSchema,
    severity: SeveritySchema,
    viewport: z.string().min(1),
    selector: z.string().min(1),
    boundingBox: BoundingBoxSchema,
    secondarySelector: z.string().min(1).optional(),
    secondaryBoundingBox: BoundingBoxSchema.optional(),
    message: z.string().min(1),
    metrics: z.record(z.string(), MetricValueSchema),
    fixHint: z.string().min(1),
  })
  .strict();

export const ViewportResultSchema = z
  .object({
    name: z.string().min(1),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    fullHeight: z.number().int().positive(),
    durationMs: z.number().finite().nonnegative(),
    defectCount: z.number().int().nonnegative(),
    errorCount: z.number().int().nonnegative(),
    warningCount: z.number().int().nonnegative(),
    screenshotPath: z.string().min(1).optional(),
    annotatedPath: z.string().min(1).optional(),
  })
  .strict();

export const ReportSummarySchema = z
  .object({
    totalDefects: z.number().int().nonnegative(),
    errors: z.number().int().nonnegative(),
    warnings: z.number().int().nonnegative(),
    passed: z.boolean(),
    byDetector: z
      .object({
        'horizontal-overflow': z.number().int().nonnegative(),
        'element-overlap': z.number().int().nonnegative(),
        'image-integrity': z.number().int().nonnegative(),
        'text-clipping': z.number().int().nonnegative(),
        'rendered-contrast': z.number().int().nonnegative(),
      })
      .strict(),
    byViewport: z.record(z.string(), z.number().int().nonnegative()),
  })
  .strict();

export const EyeproofReportSchema = z
  .object({
    schemaVersion: z.literal(SCHEMA_VERSION),
    toolVersion: z.string().min(1),
    url: z.string().min(1),
    timestamp: z.string().datetime(),
    durationMs: z.number().finite().nonnegative(),
    failOn: FailOnLevelSchema,
    summary: ReportSummarySchema,
    viewports: z.array(ViewportResultSchema),
    defects: z.array(DefectSchema),
  })
  .strict();

export function validateReport(input: unknown): EyeproofReport {
  return EyeproofReportSchema.parse(input);
}

/**
 * Canonical JSON Schema (Draft 2020-12) mirroring EyeproofReportSchema.
 */
export const REPORT_JSON_SCHEMA = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: 'https://github.com/hatimbenayad/eyeproof/docs/specs/report.schema.json',
  title: 'EyeproofReport',
  description:
    'Deterministic visual UI lint report produced by eyeproof (schemaVersion 0.1.0).',
  type: 'object',
  additionalProperties: false,
  required: [
    'schemaVersion',
    'toolVersion',
    'url',
    'timestamp',
    'durationMs',
    'failOn',
    'summary',
    'viewports',
    'defects',
  ],
  properties: {
    schemaVersion: { const: SCHEMA_VERSION },
    toolVersion: { type: 'string', minLength: 1 },
    url: { type: 'string', minLength: 1 },
    timestamp: { type: 'string', format: 'date-time' },
    durationMs: { type: 'number', minimum: 0 },
    failOn: { type: 'string', enum: ['error', 'warning', 'none'] },
    summary: { $ref: '#/$defs/ReportSummary' },
    viewports: {
      type: 'array',
      items: { $ref: '#/$defs/ViewportResult' },
    },
    defects: {
      type: 'array',
      items: { $ref: '#/$defs/Defect' },
    },
  },
  $defs: {
    DetectorName: {
      type: 'string',
      enum: [...DETECTOR_NAMES],
    },
    Severity: {
      type: 'string',
      enum: ['error', 'warning'],
    },
    BoundingBox: {
      type: 'object',
      additionalProperties: false,
      required: ['x', 'y', 'width', 'height'],
      properties: {
        x: { type: 'number' },
        y: { type: 'number' },
        width: { type: 'number', minimum: 0 },
        height: { type: 'number', minimum: 0 },
      },
    },
    Defect: {
      type: 'object',
      additionalProperties: false,
      required: [
        'id',
        'detector',
        'severity',
        'viewport',
        'selector',
        'boundingBox',
        'message',
        'metrics',
        'fixHint',
      ],
      properties: {
        id: { type: 'string', minLength: 1 },
        detector: { $ref: '#/$defs/DetectorName' },
        severity: { $ref: '#/$defs/Severity' },
        viewport: { type: 'string', minLength: 1 },
        selector: { type: 'string', minLength: 1 },
        boundingBox: { $ref: '#/$defs/BoundingBox' },
        secondarySelector: { type: 'string', minLength: 1 },
        secondaryBoundingBox: { $ref: '#/$defs/BoundingBox' },
        message: { type: 'string', minLength: 1 },
        metrics: {
          type: 'object',
          additionalProperties: {
            oneOf: [
              { type: 'number' },
              { type: 'string' },
              { type: 'boolean' },
              { type: 'array', items: { type: 'string' } },
              { $ref: '#/$defs/BoundingBox' },
            ],
          },
        },
        fixHint: { type: 'string', minLength: 1 },
      },
    },
    ViewportResult: {
      type: 'object',
      additionalProperties: false,
      required: [
        'name',
        'width',
        'height',
        'fullHeight',
        'durationMs',
        'defectCount',
        'errorCount',
        'warningCount',
      ],
      properties: {
        name: { type: 'string', minLength: 1 },
        width: { type: 'integer', minimum: 1 },
        height: { type: 'integer', minimum: 1 },
        fullHeight: { type: 'integer', minimum: 1 },
        durationMs: { type: 'number', minimum: 0 },
        defectCount: { type: 'integer', minimum: 0 },
        errorCount: { type: 'integer', minimum: 0 },
        warningCount: { type: 'integer', minimum: 0 },
        screenshotPath: { type: 'string', minLength: 1 },
        annotatedPath: { type: 'string', minLength: 1 },
      },
    },
    ReportSummary: {
      type: 'object',
      additionalProperties: false,
      required: [
        'totalDefects',
        'errors',
        'warnings',
        'passed',
        'byDetector',
        'byViewport',
      ],
      properties: {
        totalDefects: { type: 'integer', minimum: 0 },
        errors: { type: 'integer', minimum: 0 },
        warnings: { type: 'integer', minimum: 0 },
        passed: { type: 'boolean' },
        byDetector: {
          type: 'object',
          additionalProperties: false,
          required: [...DETECTOR_NAMES],
          properties: {
            'horizontal-overflow': { type: 'integer', minimum: 0 },
            'element-overlap': { type: 'integer', minimum: 0 },
            'image-integrity': { type: 'integer', minimum: 0 },
            'text-clipping': { type: 'integer', minimum: 0 },
            'rendered-contrast': { type: 'integer', minimum: 0 },
          },
        },
        byViewport: {
          type: 'object',
          additionalProperties: { type: 'integer', minimum: 0 },
        },
      },
    },
  },
} as const;

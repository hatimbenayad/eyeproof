export type DetectorName =
  | 'horizontal-overflow'
  | 'element-overlap'
  | 'image-integrity'
  | 'text-clipping'
  | 'rendered-contrast';

export type Severity = 'error' | 'warning';

export type FailOnLevel = 'error' | 'warning' | 'none';

export type LintProfile = 'strict' | 'balanced' | 'creative';

export interface BoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ViewportSpec {
  name: string;
  width: number;
  height: number;
  isMobile: boolean;
}

export type MetricValue = number | string | boolean | string[] | BoundingBox;

export interface Defect {
  id: string;
  detector: DetectorName;
  severity: Severity;
  viewport: string;
  selector: string;
  boundingBox: BoundingBox;
  secondarySelector?: string | undefined;
  secondaryBoundingBox?: BoundingBox | undefined;
  message: string;
  metrics: Record<string, MetricValue>;
  fixHint: string;
}

export interface ViewportResult {
  name: string;
  width: number;
  height: number;
  fullHeight: number;
  durationMs: number;
  defectCount: number;
  errorCount: number;
  warningCount: number;
  screenshotPath?: string | undefined;
  annotatedPath?: string | undefined;
}

export interface ReportSummary {
  totalDefects: number;
  errors: number;
  warnings: number;
  passed: boolean;
  byDetector: Record<DetectorName, number>;
  byViewport: Record<string, number>;
}

export interface EyeproofReport {
  schemaVersion: '0.1.0';
  toolVersion: string;
  url: string;
  timestamp: string;
  durationMs: number;
  failOn: FailOnLevel;
  summary: ReportSummary;
  viewports: ViewportResult[];
  defects: Defect[];
}

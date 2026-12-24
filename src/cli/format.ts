import type { EyeproofReport } from '../types/report.js';

export function formatHumanReport(report: EyeproofReport): string {
  const lines: string[] = [];
  const status = report.summary.passed ? 'PASS' : 'FAIL';

  lines.push(
    `eyeproof v${report.toolVersion} — ${status} (${report.durationMs}ms)`,
  );
  lines.push(`URL: ${report.url}`);
  lines.push(
    `Summary: ${report.summary.errors} error(s), ${report.summary.warnings} warning(s) across ${report.viewports.length} viewport(s)`,
  );

  if (report.defects.length > 0) {
    lines.push('');
    for (const d of report.defects) {
      const tag = d.severity === 'error' ? 'ERROR' : 'WARN ';
      lines.push(
        `  [${d.id}] ${tag} (${d.viewport}) ${d.detector} @ ${d.selector}`,
      );
      lines.push(`          ${d.message}`);
      lines.push(`          Fix: ${d.fixHint}`);
    }
  }

  const annotated = report.viewports.filter((v) => v.annotatedPath);
  if (annotated.length > 0) {
    lines.push('');
    lines.push('Annotated screenshots:');
    for (const vp of annotated) {
      if (vp.annotatedPath) {
        lines.push(`  - ${vp.name}: ${vp.annotatedPath}`);
      }
    }
  }

  return `${lines.join('\n')}\n`;
}

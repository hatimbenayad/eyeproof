import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { REPORT_JSON_SCHEMA } from '../src/schemas/report.schema.js';

const outPath = path.resolve(process.cwd(), 'docs/specs/report.schema.json');
writeFileSync(outPath, `${JSON.stringify(REPORT_JSON_SCHEMA, null, 2)}\n`, 'utf8');
console.log(`Wrote JSON Schema to ${outPath}`);

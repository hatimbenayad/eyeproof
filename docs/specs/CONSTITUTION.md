# `eyeproof` Engineering Constitution

> **Status:** Draft v0.1 (Phase 1 — Pending Approval)  
> **Scope:** Governs all specification, architecture, implementation, testing, and release decisions for `eyeproof`.

---

## 1. Mission & Core Identity

`eyeproof` is a **100% local, zero-API-key, deterministic visual UI linter and MCP server** that gives human developers and coding agents reliable "eyes" on `localhost` web applications.

- **ESLint** catches syntax and logic bugs.
- **TypeScript** catches type bugs.
- **`eyeproof`** catches broken pixels—clipped text, overlapping elements, horizontal scroll leaks, rendered WCAG contrast failures, and broken or distorted images—in under 4 seconds on CPU with zero cloud VLM calls.

---

## 2. Non-Negotiable Engineering Principles

### 2.1 Zero Cloud Dependencies & 100% Local Execution
- **No external API calls:** `eyeproof` MUST NEVER call OpenAI, Anthropic, Google Gemini, or any hosted vision/LLM service.
- **No telemetry or outbound network requests:** Beyond fetching the user-specified target URL (typically `http://localhost:*`), `eyeproof` MUST NOT make outbound HTTP requests at runtime.
- **Pure local CPU computation:** All visual analysis MUST rely strictly on Playwright DOM geometry and deterministic local pixel/computer-vision heuristics.

### 2.2 Spec-Driven Development (SDD) & AI-DLC Discipline
- **Specs are the single source of truth:** All detector formulas, thresholds, false-positive exclusions, JSON schemas, CLI flags, exit codes, and MCP contracts live in `docs/specs/`.
- **Spec-first updates:** If implementation uncovers an edge case or threshold adjustment, `docs/specs/SPEC.md` MUST be updated before changing application code.
- **Bolt-based vertical slices:** Construction proceeds strictly one Bolt at a time (`docs/specs/BOLTS.md`). Each Bolt begins with failing automated tests (TDD) and ends with passing `typecheck`, `lint`, and `test` gates.

### 2.3 Zero-Friction Node.js Distribution
- **Single-command execution:** `npx eyeproof <url>` MUST work out of the box on Node.js `>= 20.0.0` (Windows, macOS, Linux).
- **No Python runtime requirement:** v0.1 MUST be 100% TypeScript/Node.js (ESM) with zero Python dependencies.
- **Strict TypeScript:** `strict: true`, `noUncheckedIndexedAccess: true`, `exactOptionalPropertyTypes: true`, and `noImplicitOverride: true`. No `any` in production code (`unknown` with explicit runtime validation where external data enters).

### 2.4 Determinism & Reproducibility
- **Bit-consistent results:** Running `eyeproof` twice against the same static fixture MUST yield identical defect sets, severities, selectors, bounding boxes, and deterministic IDs.
- **Fixed rendering environment:** Headless Chromium launches with deterministic flags (`deviceScaleFactor: 1`, animations paused/settled, consistent locale/color-scheme defaults) so measurements do not drift across runs.
- **Explicit ordering:** Defects MUST be sorted deterministically by `(viewport order, severity desc, detector name, boundingBox.y, boundingBox.x, selector)` before assigning sequential defect IDs (`EP-001`, `EP-002`, ...).

---

## 3. False-Positive Prevention Policy (Precision First)

A visual linter that cries wolf gets uninstalled immediately by humans and sends coding agents into destructive fix loops. Therefore:

1. **Zero False Positives on Clean Control Gate:** Every detector MUST achieve **0 false positives** against the canonical clean control fixture (`fixtures/clean-control.html` — a realistic modern SaaS landing page with sticky nav, hero photo with dark scrim, CSS Grid cards, responsive tables, ellipsis truncation, badges, icons, and an interactive modal).
2. **100% Recall on Planted Bug Gate:** Every detector MUST achieve **100% recall** on its dedicated synthetic bug fixtures (every planted visual defect detected with accurate bounding box and selector).
3. **Explicit Exclusion Rules:** Every known intentional web pattern (`.sr-only`, `text-overflow: ellipsis`, `-webkit-line-clamp`, `object-fit: cover|contain`, `pointer-events: none`, active modals, scrollable `overflow-x: auto` containers, disabled controls) MUST be explicitly encoded and unit-tested as non-defects.
4. **Opt-out Escape Hatch:** Any DOM subtree marked with `data-eyeproof-ignore` (or `data-eyeproof-ignore="rendered-contrast,element-overlap"`) MUST be respected consistently across all detectors.
5. **Dual-Signal Verification for Ambiguous Defects:** Where DOM geometry alone can lie (borderline text clipping, text over images/gradients), detectors MUST cross-verify with local rendered pixel data from the screenshot before emitting a defect.

---

## 4. Performance & Resource Budgets

| Metric | Target Budget | Hard Ceiling |
| :--- | :--- | :--- |
| Full 3-viewport inspection (`mobile`, `tablet`, `desktop`) on a standard localhost page | **< 4.0 seconds** | 6.0 seconds |
| Single Chromium browser launch overhead | < 800 ms | 1,500 ms |
| Parallel 3-viewport capture + DOM extraction | < 1,500 ms | 2,500 ms |
| Pixel decode + all 5 detectors (3 viewports total) | < 600 ms | 1,000 ms |
| Annotated PNG generation (3 viewports total) | < 400 ms | 700 ms |
| Peak Node.js RSS memory (excluding Chromium) | < 250 MB | 400 MB |
| Max screenshot height cap (safety guard) | 8,000 px | 8,000 px |

### Performance Rules
- **Single browser, parallel pages:** Launch Chromium once per run and execute viewport captures concurrently across isolated pages/contexts.
- **No `networkidle` hangs on dev servers:** Local dev servers (Vite, Next.js, Webpack HMR) maintain persistent WebSockets. Default readiness MUST wait for `load` + `document.fonts.ready` + decoded visible images + a bounded settle delay (`150ms`), NOT unbounded `networkidle`.
- **Zero redundant copies:** Decode each viewport PNG once into a shared immutable `PixelSurface` (`Uint8Array` RGBA) passed read-only to pixel detectors (`text-clipping`, `rendered-contrast`).
- **O(N log N) or pruned spatial checks:** Pairwise checks (`element-overlap`) MUST use spatial sorting / sweep-line pruning on bounding boxes rather than naive unfiltered $O(N^2)$ over all DOM nodes.

---

## 5. Code Quality & Operational Standards

- **Zero stdout pollution in machine modes:**
  - In `--json` CLI mode, `stdout` MUST contain ONLY valid JSON; diagnostics go to `stderr`.
  - In `eyeproof mcp` mode, `stdout` is exclusively owned by the JSON-RPC stdio transport; all logs MUST go to `stderr`.
- **Clean resource teardown:** Browser processes, Playwright contexts, and ephemeral HTTP servers MUST always be closed inside `try / finally` blocks and on `SIGINT`/`SIGTERM`, preventing orphaned Chromium processes.
- **Actionable agent-ready output:** Every defect MUST include a concrete, selector-aware `fixHint` explaining *what* broke, *measured vs. expected* metrics, and *which CSS/HTML change* fixes it.
- **Verification commands required at every Bolt gate:**
  - `npm run typecheck` (`tsc --noEmit`)
  - `npm run lint` (ESLint flat config + TypeScript rules)
  - `npm test` (Vitest unit + synthetic fixture integration suite)

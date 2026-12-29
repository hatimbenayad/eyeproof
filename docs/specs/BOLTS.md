# `eyeproof` Bolt Execution Plan (Phase 2 Construction)

> **Status:** Completed (v0.2.0 — Bolts 1–10 Implemented & Merged)  
> **Methodology:** Vertical-slice Bolts executed strictly sequentially. Each Bolt follows TDD (tests first against `SPEC.md`), passes `typecheck` + `lint` + `test`, and stops at a Human Approval Gate before advancing.

---

## Overview of Bolts

| Bolt | Focus | Key `SPEC.md` Sections | Primary Deliverable |
| :---: | :--- | :--- | :--- |
| **Bolt 1** | Scaffold, Schemas & Synthetic Fixtures | §1, §2, §5 | Repo config, Zod/JSON schemas, fixture HTTP server, 6 HTML fixtures |
| **Bolt 2** | Playwright Capture & DOM Extractor | §2, §3 | Multi-viewport Chromium capture + single-pass DOM/Range snapshot + `PixelSurface` |
| **Bolt 3** | Geometric Detectors | §4.1, §4.2, §4.3 | `horizontal-overflow`, `element-overlap`, `image-integrity` + fixture tests |
| **Bolt 4** | Pixel / CV Detectors | §4.4, §4.5 | `text-clipping`, `rendered-contrast` + color/Otsu math + fixture tests |
| **Bolt 5** | Annotator & CLI | §6, §7 | Neon SVG-over-PNG renderer, `eyeproof <url>` CLI, CI exit codes |
| **Bolt 6** | MCP Server & Agent Packaging | §8, FR-07 | `eyeproof mcp` stdio server, E2E MCP client test, `SKILL.md`, `llms.txt` |

---

## Bolt 1: Project Scaffold, Schemas & Synthetic Bug Fixtures

**Satisfies:** `CONSTITUTION.md` §2.3, §3; `SPEC.md` §1, §2, §5.

### Scope
1. Initialize `package.json` (ESM, Node `>= 20`, `bin: { eyeproof }`, scripts: `build`, `typecheck`, `lint`, `test`), `tsconfig.json` (strict), `eslint.config.js`, and `vitest.config.ts`.
2. Install runtime and dev dependencies (`playwright`, `sharp`, `zod`, `commander`, `@modelcontextprotocol/sdk`, `vitest`, `typescript`, `eslint`, `typescript-eslint`, `tsup`).
3. Implement core TypeScript types (`src/types/report.ts`, `snapshot.ts`, `pixel.ts`), viewport preset parser (`src/core/viewports.ts`), and Zod schemas (`src/schemas/report.schema.ts` + generated `docs/specs/report.schema.json`).
4. Build the local deterministic fixture HTTP server (`test/fixtures/server.ts`) and create the **6 synthetic HTML fixtures** + local test images:
   - `clean-control.html`: Realistic modern SaaS page (sticky header with proper hero offset, hero photo with dark scrim + crisp white text, 3-col responsive CSS Grid cards, intentional `text-overflow: ellipsis` subtitle, `overflow-x: auto` wide data table, `object-fit: cover` avatars, `.sr-only` skip link, corner badge on avatar, disabled button). **Expected defects: 0 across all viewports.**
   - `bug-horizontal-overflow.html`: Fixed `600px` card leaking on mobile + negative-right element protruding on desktop, alongside a *safe* `overflow-x: auto` table and `overflow-x: hidden` hero blob (to verify precision).
   - `bug-element-overlap.html`: Sticky header colliding with `<h1>` at `y=0`, overlapping sibling buttons, and colliding absolute text cards, alongside a *safe* open `<dialog>` modal and `pointer-events: none` watermark.
   - `bug-image-integrity.html`: Broken `<img>` (`404.png`) + squashed portrait photo (`400x100`, `object-fit: fill`) + stretched banner, alongside *safe* `object-fit: cover` and `object-fit: contain` images and a `1x1` tracker.
   - `bug-text-clipping.html`: Fixed-height `overflow: hidden` card clipping paragraph text vertically + `nowrap` `overflow: hidden` pill clipping text horizontally without ellipsis, alongside *safe* `text-overflow: ellipsis`, `-webkit-line-clamp: 2`, and `overflow-y: auto` boxes.
   - `bug-rendered-contrast.html`: Light gray text on white (`#b8b8b8` on `#ffffff`), white text directly over bright sky half of a busy local hero image, low-contrast text on a bright gradient, alongside *safe* dark-scrim text over the same hero image, WCAG AA passing `#595959` on `#ffffff`, and a disabled low-contrast button.

### Acceptance Tests (TDD First)
- Schema validation tests (valid report passes, malformed defect/enum rejected).
- Viewport parser unit tests (`mobile,tablet,desktop`, custom `1280x720`, invalid dimensions rejected).
- Fixture server smoke test confirming all 6 fixtures and local PNG assets serve HTTP `200` cleanly.

### Exit Gate
- `npm run typecheck`, `npm run lint`, `npm test` all green.

---

## Bolt 2: Playwright Capture Engine & Pixel Decoder

**Satisfies:** `CONSTITUTION.md` §4; `SPEC.md` §2, §3.

### Scope
1. Implement `src/capture/browser.ts` (shared Chromium launch, deterministic flags, graceful teardown, optional reusable singleton for MCP).
2. Implement `src/capture/dom-extractor.ts` (single-pass `page.evaluate` returning `DomSnapshot` with selectors, rects, computed styles, `Range.getClientRects()`, clipping rects, modal occlusion, `.sr-only`, `data-eyeproof-ignore`, and image metadata).
3. Implement `src/capture/page-capture.ts` (parallel multi-viewport capture with `load` + `document.fonts.ready` + image decode + `settleMs`, 8000px fullPage cap).
4. Implement `src/pixel/codec.ts` (`sharp`-backed `decodePngToSurface(buffer): Promise<PixelSurface>`).
5. Implement `src/capture/html-server.ts` (ephemeral `127.0.0.1` server for inline HTML inspection).

### Acceptance Tests (TDD First)
- Capture `clean-control.html` across `mobile`, `tablet`, `desktop` in parallel; assert screenshot dimensions match viewport widths at 1x DPI and `DomSnapshot` extracts expected selectors, text `Range` rects, image natural sizes, `.sr-only` flags, and `data-eyeproof-ignore` flags.
- Assert `decodePngToSurface` returns exact `width * height * 4` RGBA buffer matching known solid-color fixture pixels.
- Assert 3-viewport capture completes well under `2.5s` on local fixture server.

### Exit Gate
- `npm run typecheck`, `npm run lint`, `npm test` all green; report capture latency numbers.

---

## Bolt 3: Geometric Detectors (`horizontal-overflow`, `element-overlap`, `image-integrity`)

**Satisfies:** `SPEC.md` §4.1, §4.2, §4.3.

### Scope
1. Implement `src/detectors/horizontal-overflow.ts` (viewport leak check, ancestor-clipping exclusion, leaf-most culprit pruning).
2. Implement `src/detectors/element-overlap.ts` (sweep-line spatial pruning, tightened text Range rects, modal/popover/decorative/badge/hero-bg exclusions).
3. Implement `src/detectors/image-integrity.ts` (broken image detection + content-box aspect ratio distortion with `object-fit` exclusions).
4. Implement `src/detectors/index.ts` (registry + deterministic sorting & `EP-001` ID assignment).

### Acceptance Tests (TDD First)
- Pure unit tests on synthetic `DomSnapshot` inputs for edge cases (subpixel 0.5px tolerance, nested scroll containers, `object-fit: cover`, modal occlusion, fixed header collision).
- Full Playwright integration tests against:
  - `bug-horizontal-overflow.html` -> 100% recall on planted leaks, 0 false positives on safe scroll table & clipped hero blob.
  - `bug-element-overlap.html` -> 100% recall on planted collisions, 0 false positives on open modal & `pointer-events: none` layer.
  - `bug-image-integrity.html` -> 100% recall on broken & distorted images, 0 false positives on `object-fit: cover/contain` & `1x1` tracker.
  - `clean-control.html` (all 3 viewports) -> **0 defects**.

### Exit Gate
- `npm run typecheck`, `npm run lint`, `npm test` all green; show sample JSON defects from each fixture.

---

## Bolt 4: Pixel / CV Detectors (`text-clipping`, `rendered-contrast`)

**Satisfies:** `SPEC.md` §4.4, §4.5.

### Scope
1. Implement `src/pixel/color.ts` (exact WCAG 2.1 sRGB linearization, luminance, contrast ratio, RGB Euclidean distance, median/percentile helpers, 1D Otsu thresholding).
2. Implement `src/detectors/text-clipping.ts` (DOM scroll/Range clipping + 2px interior strip pixel ink verification + border inset guard + ellipsis/line-clamp exclusions).
3. Implement `src/detectors/rendered-contrast.ts` (horizontal tiling for wide lines, color-anchored core stroke percentile sampling, background ring + interior background separation, busy-photo worst-quartile check, AA calibration).
4. Wire all 5 detectors into `src/core/inspector.ts` (`inspectUrl` and `inspectHtml`).

### Acceptance Tests (TDD First)
- Pure unit tests for `color.ts` (exact WCAG reference pairs: `#000`/`#fff` = 21.0, `#767676`/`#fff` = 4.54, `#b8b8b8`/`#fff` = 1.98; Otsu split on synthetic bimodal buffers).
- Full Playwright integration tests against:
  - `bug-text-clipping.html` -> 100% recall on vertical & horizontal clips, 0 false positives on `text-overflow: ellipsis`, `-webkit-line-clamp`, and scrollable boxes.
  - `bug-rendered-contrast.html` -> 100% recall on gray-on-white, white-text-over-bright-hero-sky, and gradient contrast failures; 0 false positives on dark-scrim hero text, passing WCAG AA text, and disabled button.
  - `clean-control.html` (all 3 viewports, all 5 detectors) -> **0 defects**!

### Exit Gate
- `npm run typecheck`, `npm run lint`, `npm test` all green; report exact measured contrast ratios and edge ink pixel counts on fixtures.

---

## Bolt 5: Annotated PNG Renderer & CLI (`eyeproof`)

**Satisfies:** `SPEC.md` §6, §7.

### Scope
1. Implement `src/annotator/svg-overlay.ts` (pure SVG generator for 36px dark legend bar, color-coded bounding boxes, overlap secondary dashed boxes, auto-positioned `EP-001` pill badges).
2. Implement `src/annotator/render-annotated.ts` (`sharp` extend + composite onto PNG, plus optional base64 thumbnail generator).
3. Implement `src/cli/format.ts`, `src/cli/exit-codes.ts`, and `src/cli/index.ts` (`commander` CLI with all flags from `SPEC.md` §7.1 and strict `--json` stdout purity).
4. Configure `tsup` build producing executable `dist/cli/index.js` with `#!/usr/bin/env node`.

### Acceptance Tests (TDD First)
- Unit tests for SVG generator (valid XML escaping, legend counts, badge coordinates clamped inside canvas) and exit code evaluator (`0`, `1`, `2`, `3`).
- Integration test spawning the built CLI binary against the fixture server:
  - Clean page -> exit code `0`, valid JSON on `--json`, 0 defects.
  - Broken page -> exit code `1` (with `--fail-on error`), exit code `0` (with `--fail-on none`), writes valid `report.json` + non-empty `<viewport>-annotated.png` whose dimensions equal `(captureWidth, captureHeight + 36)`.
  - Invalid URL / bad flags -> exit code `2` / `3`.

### Exit Gate
- `npm run build`, `npm run typecheck`, `npm run lint`, `npm test` all green; inspect generated annotated PNGs visually with `read_file` to verify crisp boxes, readable labels, and legend bar.

---

## Bolt 6: MCP Server (`eyeproof mcp`) & Agent Packaging

**Satisfies:** `SPEC.md` §8; FR-07.

### Scope
1. Implement `src/mcp/server.ts` using `@modelcontextprotocol/sdk` (`Server` / `McpServer` + `StdioServerTransport`) registering `inspect_url`, `inspect_html`, and `list_detectors`.
2. Wire `eyeproof mcp` subcommand in `src/cli/index.ts` ensuring zero non-protocol writes to `stdout` and clean browser teardown on exit.
3. Author initial `SKILL.md` and `llms.txt` at repository root (finalized/verified in Phase 3).

### Acceptance Tests (TDD First)
- End-to-end MCP stdio integration test using `@modelcontextprotocol/sdk` `Client` + `StdioClientTransport` spawning `node dist/cli/index.js mcp`:
  - `listTools()` returns `inspect_url`, `inspect_html`, `list_detectors`.
  - `callTool('inspect_url', ...)` against broken fixture returns valid `EyeproofReport` JSON + annotated PNG paths (+ base64 `image` block when `includeThumbnails: true`).
  - `callTool('inspect_html', ...)` with inline broken HTML detects the planted defect, then with fixed HTML returns `0` defects (verifying the full agent fix-verify loop!).

### Exit Gate
- `npm run build`, `npm run typecheck`, `npm run lint`, `npm test` all green. Ready to proceed to **Phase 3: Operations & Launch Readiness**.

---

## v0.2 Bolts (Post-v0.1.0 Roadmap)

### Bolt 7: Creative & Scroll-Animated Website Support (`SPEC.md` §9)
- Add `scrollSweep` (`--scroll-sweep`) to `page-capture.ts`, `inspector.ts`, CLI, and MCP (`inspect_url`, `inspect_html`).
- Extract `mixBlendMode` in `dom-extractor.ts` and route `difference`/`exclusion` through Otsu in `rendered-contrast.ts`.
- Exclude full-bleed `<canvas>` background layers in `element-overlap.ts`.
- Add `--profile strict | balanced | creative` across `DetectorContext`, `element-overlap.ts`, `rendered-contrast.ts`, CLI, and MCP.
- Verify with `test/fixtures/bug-creative-scroll.html` + `test/integration/bolt7-creative.integration.test.ts`.

### Bolt 8: Project Config (`eyeproof.config.json`) & `npm pkg fix`
### Bolt 9: Visual Regression Diff Mode (`eyeproof diff` + MCP `compare_baseline`)
### Bolt 10: GitHub Actions CI Workflow


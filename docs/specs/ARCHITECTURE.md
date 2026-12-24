# `eyeproof` System Architecture

> **Status:** Draft v0.1 (Phase 1 — Pending Approval)  
> **Runtime:** Node.js `>= 20` | TypeScript 5.x (ESM, Strict Mode)

---

## 1. End-to-End Data Flow

```mermaid
flowchart LR
    A["CLI / MCP Entry\n(eyeproof <url> | eyeproof mcp)"] --> B["Orchestrator\n(src/core/inspector.ts)"]
    B --> C["Browser Capture Engine\n(Playwright Chromium — 1 browser, N parallel pages)"]
    C --> D1["DOM Geometry Snapshot\n(rects, styles, text Ranges, clip rects)"]
    C --> D2["Raw PNG Buffer\n(full-page @ 1x DPI)"]
    D2 --> E["Pixel Decoder\n(sharp -> PixelSurface RGBA)"]
    D1 --> F["Detector Pipeline\n(5 Pure, Isolated Detectors)"]
    E --> F
    F --> G["Deterministic Sorter & ID Assigner\n(EP-001..EP-N)"]
    G --> H1["JSON Report Builder\n(Zod-validated EyeproofReport)"]
    G --> H2["SVG-over-PNG Annotator\n(sharp composite -> annotated.png)"]
    D2 --> H2
    H1 --> I["CLI Reporter / MCP stdio Response"]
    H2 --> I
```

---

## 2. Module Boundaries & Directory Layout

```text
eyeproof/
├── docs/
│   └── specs/
│       ├── CONSTITUTION.md
│       ├── SPEC.md
│       ├── ARCHITECTURE.md
│       ├── BOLTS.md
│       └── report.schema.json          # Generated from Zod schema (Bolt 1)
├── src/
│   ├── index.ts                        # Public programmatic API exports
│   ├── types/
│   │   ├── report.ts                   # Defect, EyeproofReport, ViewportSpec
│   │   ├── snapshot.ts                 # DomSnapshot, ElementNode, TextRangeRect
│   │   └── pixel.ts                    # PixelSurface, RGB, Rect
│   ├── schemas/
│   │   └── report.schema.ts            # Zod schemas + JSON Schema export
│   ├── capture/
│   │   ├── browser.ts                  # Shared Chromium lifecycle & cleanup
│   │   ├── dom-extractor.ts            # In-page evaluated DOM & Range extractor
│   │   ├── page-capture.ts             # Multi-viewport parallel capture coordinator
│   │   └── html-server.ts              # Ephemeral 127.0.0.1 server for inspect_html
│   ├── pixel/
│   │   ├── codec.ts                    # ImageCodec abstraction (sharp implementation)
│   │   └── color.ts                    # WCAG 2.1 sRGB luminance, contrast, Otsu, RGB math
│   ├── detectors/
│   │   ├── index.ts                    # Detector registry & runner
│   │   ├── horizontal-overflow.ts      # Detector 1 (Geometric)
│   │   ├── element-overlap.ts          # Detector 2 (Geometric + sweep-line)
│   │   ├── image-integrity.ts          # Detector 3 (Geometric + natural dims)
│   │   ├── text-clipping.ts            # Detector 4 (Hybrid DOM + Pixel edge check)
│   │   └── rendered-contrast.ts        # Detector 5 (Local pixel-sampled WCAG 2.1)
│   ├── annotator/
│   │   ├── svg-overlay.ts              # Pure SVG generator (boxes, badges, legend)
│   │   └── render-annotated.ts         # Composites SVG onto PNG + thumbnail generator
│   ├── core/
│   │   ├── inspector.ts                # Top-level inspectUrl() / inspectHtml() orchestrator
│   │   └── viewports.ts                # Preset parser & WxH validation
│   ├── cli/
│   │   ├── index.ts                    # Executable entry (#!/usr/bin/env node)
│   │   ├── format.ts                   # Human terminal summary formatter
│   │   └── exit-codes.ts               # Exit code constants & threshold evaluator
│   └── mcp/
│       └── server.ts                   # @modelcontextprotocol/sdk stdio MCP server
├── test/
│   ├── fixtures/
│   │   ├── server.ts                   # Local static HTTP fixture server for Vitest
│   │   ├── clean-control.html          # Zero-false-positive modern SaaS control page
│   │   ├── bug-horizontal-overflow.html
│   │   ├── bug-element-overlap.html
│   │   ├── bug-image-integrity.html
│   │   ├── bug-text-clipping.html
│   │   ├── bug-rendered-contrast.html
│   │   └── assets/                     # Deterministically generated local test PNGs
│   ├── unit/                           # Pure unit tests (color math, schemas, SVG, detectors)
│   └── integration/                    # Full Playwright + fixture verification tests
├── scripts/
│   └── demo.ts                         # Phase 3 broken->fixed pricing page demo script
├── SKILL.md                            # Agent discovery skill (Bolt 6 / Phase 3)
├── llms.txt                            # Agent-readable overview (Bolt 6 / Phase 3)
├── package.json
├── tsconfig.json
└── vitest.config.ts
```

---

## 3. Architectural Contracts & Isolation Rules

### 3.1 Pure Detector Contract
Every detector implements a single pure interface with zero Playwright or filesystem coupling:

```ts
export interface DetectorContext {
  viewport: ViewportSpec;
  snapshot: DomSnapshot;
  surface: PixelSurface;
}

export interface Detector {
  readonly name: DetectorName;
  readonly description: string;
  run(ctx: DetectorContext): Omit<Defect, 'id'>[];
}
```

**Why this matters:**
- Detectors can be unit-tested in `< 5ms` with synthetic `DomSnapshot` + synthetic `PixelSurface` buffers without launching a browser.
- Detectors are completely decoupled from `sharp` vs. `pngjs` (they read raw `Uint8Array` RGBA pixels via `PixelSurface`).
- Adding new detectors in v0.2+ requires zero changes to capture or reporting.

### 3.2 In-Page DOM Extraction (`dom-extractor.ts`)
- Executed inside `page.evaluate(...)` as a single batched round-trip per viewport (never N Playwright `locator.boundingBox()` IPC calls!).
- Single-pass extraction gathers for every relevant element:
  - Unique stable CSS selector (`#id` if unique, else short `tag.class:nth-of-type` path anchored to nearest ID or `body`).
  - `rect` (document-space bounding box), `clientWidth/Height`, `scrollWidth/Height`, `padding`, `border`.
  - Computed styles needed by detectors (`display`, `visibility`, `opacity`, `overflowX/Y`, `textOverflow`, `whiteSpace`, `webkitLineClamp`, `pointerEvents`, `position`, `zIndex`, `color`, `fontSize`, `fontWeight`, `objectFit`, `clip`, `clipPath`, `textFillColor`).
  - Direct text `Range.getClientRects()` tightened rects (filtered to non-empty rects).
  - Precomputed `effectiveClipRect`, `effectiveOpacity`, `ancestorIds`, `isSrOnly`, `isIgnored`, `isInActiveModal`, `occludedByModal`, `isDisabled`.
  - Image metadata (`complete`, `naturalWidth`, `naturalHeight`, `currentSrc`, `alt`) for `<img>`.
- Extracting everything in **one** `page.evaluate` call keeps DOM extraction under **15–40 ms** per viewport even on 2,000-node pages.

### 3.3 Browser Lifecycle & Concurrency (`browser.ts` & `page-capture.ts`)
- **CLI runs:** Launch one headless Chromium instance per invocation, capture all requested viewports concurrently via `Promise.all` (each viewport in its own `BrowserContext` with exact `viewport` and `deviceScaleFactor: 1`), then close the browser in `finally`.
- **MCP server runs:** Maintain a **lazy singleton Chromium instance** with an idle shutdown timer (e.g., 60s of inactivity) so consecutive `inspect_url` / `inspect_html` calls during an agent edit-verify loop skip the ~500ms Chromium cold-start and complete in **~1.0–1.5s**! Always close on `SIGINT` / `SIGTERM` / stdin EOF.

### 3.4 Pixel Processing & Annotation (`sharp` vs. `pngjs`)
- **Recommended primary choice: `sharp` (libvips)**
  - **Pros:**
    - Fast native PNG decode to raw RGBA `Uint8Array` (~8ms for 1440×900 vs. ~35ms in `pngjs`).
    - Built-in high-DPI vector SVG compositing (`sharp(png).extend({ top: 36 }).composite([{ input: svgBuffer }])`) renders razor-sharp neon bounding boxes, rounded pill badges, and legible sans/monospace legend typography with zero extra font/canvas dependencies.
    - Fast thumbnail resizing (`resize({ width: 800 })`) for MCP `includeThumbnails` mode.
    - Ships prebuilt N-API binaries for Windows/macOS/Linux (`@img/sharp-*`) so `npx eyeproof` requires no C++ compiler.
  - **Trade-off vs. `pngjs`:**
    - `pngjs` is 100% pure JS (smaller install, zero native binary risk on exotic architectures like Alpine/ARM musl), **but** lacks vector text/SVG rendering—meaning annotated PNG badges & legends would require either a coarse 5×7 bitmap pixel font or an additional native SVG rasterizer (`@resvg/resvg-js`).
  - **Abstraction:** Because `PixelSurface` isolates all detectors from the image library, swapping `sharp` for `pngjs` (or offering a fallback) affects only `src/pixel/codec.ts` and `src/annotator/render-annotated.ts`.

---

## 4. Dependency Choices

| Responsibility | Package | Rationale |
| :--- | :--- | :--- |
| Headless Browser | `playwright` (Chromium) | Industry-standard reliable rendering, fast multi-context capture, crisp `fullPage` screenshots. |
| Pixel Decode & SVG Compositing | `sharp` | Fastest RGBA decode + crisp vector SVG annotation overlay + thumbnail scaling via prebuilt N-API binaries. |
| Schema & Validation | `zod` | Runtime validation for CLI/MCP inputs & `EyeproofReport` + clean JSON Schema generation. |
| CLI Framework | `commander` | Mature, zero-magic subcommand (`eyeproof <url>` + `eyeproof mcp`) and flag parsing, tiny footprint. |
| MCP Server | `@modelcontextprotocol/sdk` | Official MCP TypeScript SDK with typed stdio transport and tool registration. |
| Test Runner | `vitest` | Fast TypeScript-native test runner with clean parallel/sequential suite control. |
| Linting | `eslint` + `typescript-eslint` | Strict flat-config TypeScript linting. |
| Build / Packaging | `tsup` (or `tsc`) | Fast ESM bundling + clean `bin` executable + `.d.ts` declaration output for `npx eyeproof`. |

import { existsSync } from 'node:fs';
import { type Browser, chromium } from 'playwright';

export interface BrowserManagerOptions {
  /**
   * Optional idle timeout (ms) after which an unused browser instance is closed.
   * Useful for long-lived MCP server sessions. Default: 0 (no auto-close timer).
   */
  idleTimeoutMs?: number | undefined;
}

const DETERMINISTIC_CHROMIUM_ARGS = [
  '--disable-gpu',
  '--disable-dev-shm-usage',
  '--font-render-hinting=none',
  '--disable-background-timer-throttling',
  '--disable-renderer-backgrounding',
];

export class ChromiumNotInstalledError extends Error {
  constructor(executablePath: string) {
    super(
      `Playwright Chromium executable not found at "${executablePath}". Run \`npx playwright install chromium\` once and retry.`,
    );
    this.name = 'ChromiumNotInstalledError';
  }
}

export async function launchDeterministicBrowser(): Promise<Browser> {
  const executablePath = chromium.executablePath();
  if (!existsSync(executablePath)) {
    throw new ChromiumNotInstalledError(executablePath);
  }

  return await chromium.launch({
    headless: true,
    args: DETERMINISTIC_CHROMIUM_ARGS,
  });
}

/**
 * Manages a shared Chromium browser instance with deterministic flags,
 * optional idle timeout (for MCP), and safe idempotent teardown.
 */
export class BrowserManager {
  private browser: Browser | null = null;
  private launching: Promise<Browser> | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly idleTimeoutMs: number;

  constructor(options: BrowserManagerOptions = {}) {
    this.idleTimeoutMs = options.idleTimeoutMs ?? 0;
  }

  async getBrowser(): Promise<Browser> {
    this.clearIdleTimer();

    if (this.browser?.isConnected()) {
      return this.browser;
    }

    if (this.launching) {
      return await this.launching;
    }

    this.launching = launchDeterministicBrowser()
      .then((browser) => {
        this.browser = browser;
        this.launching = null;
        return browser;
      })
      .catch((err: unknown) => {
        this.launching = null;
        throw err;
      });

    return await this.launching;
  }

  touchIdleTimer(): void {
    this.clearIdleTimer();
    if (this.idleTimeoutMs > 0 && this.browser?.isConnected()) {
      this.idleTimer = setTimeout(() => {
        void this.close();
      }, this.idleTimeoutMs);
      this.idleTimer.unref();
    }
  }

  async close(): Promise<void> {
    this.clearIdleTimer();
    const pending = this.launching;
    if (pending) {
      try {
        const b = await pending;
        await b.close();
      } catch {
        // Ignore launch error during shutdown
      }
      this.browser = null;
      return;
    }

    const active = this.browser;
    this.browser = null;
    if (active?.isConnected()) {
      await active.close();
    }
  }

  private clearIdleTimer(): void {
    if (this.idleTimer !== null) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
  }
}

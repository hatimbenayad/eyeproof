export const EXIT_CODES = {
  OK: 0,
  DEFECTS_FAILED: 1,
  INVALID_ARGS: 2,
  RUNTIME_ERROR: 3,
} as const;

export type ExitCode = (typeof EXIT_CODES)[keyof typeof EXIT_CODES];

export function exitCodeForPassed(passed: boolean): ExitCode {
  return passed ? EXIT_CODES.OK : EXIT_CODES.DEFECTS_FAILED;
}

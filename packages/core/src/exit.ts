/**
 * 0 passed, 1 violations, 2 policy or input invalid, 3 capture incomplete or internal error
 * (seed 4.8). A runner must turn any other uncaught error into 3: Node would exit 1, which reads
 * as violations.
 */
export type ExitCode = 0 | 1 | 2 | 3;

export type RunOutcome = {
  violations: number;
  policyInvalid: boolean;
  /**
   * Part of the traffic was not inspected, so a count of zero proves nothing: the completeness
   * check failed, or a body was longer than `scan` reads (`isTruncated`).
   */
  captureIncomplete: boolean;
};

/**
 * The gate's verdict. An invalid policy outranks everything, since nothing was judged; an
 * incomplete capture outranks violations, since the run cannot be read as a whole.
 */
export function exitCode({ violations, policyInvalid, captureIncomplete }: RunOutcome): ExitCode {
  if (policyInvalid) return 2;
  if (captureIncomplete) return 3;
  // Only a count of exactly zero passes.
  return violations === 0 ? 0 : 1;
}

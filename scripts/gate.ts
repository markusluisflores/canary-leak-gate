// The gate: plays the demo flow under capture and exits 0 (clean), 1 (violations), 2 (policy or
// input invalid) or 3 (capture incomplete or internal error). Writes `findings.json` to GATE_OUT
// (default `gate-results/`), the job summary and the annotations.
// GATE_LEAKS (default `gate-leaks.json`) lists the catalogue entries to turn on.

/** An error nobody caught must not leave Node's exit 1, which reads as violations. */
function fail(err: unknown): void {
  process.stderr.write(`${err instanceof Error ? (err.stack ?? err.message) : String(err)}\n`);
  process.exit(3);
}
process.on('uncaughtException', fail);

// Loaded only now: a module that fails to load under a static import would exit 1.
import('./gate-run')
  .then(({ main }) => main())
  .then((code) => {
    process.exitCode = code;
  }, fail);

import type { Wire } from '../wire';
import { perform } from './send.js';

/** A dedicated worker that sends what the page hands it. */
const scope = self as unknown as {
  onmessage: ((e: MessageEvent<Wire>) => void) | null;
  postMessage(m: unknown): void;
};

scope.onmessage = (e) => {
  perform(e.data).then(
    () => scope.postMessage({ ok: true }),
    (err: unknown) => scope.postMessage({ ok: false, error: String(err) }),
  );
};

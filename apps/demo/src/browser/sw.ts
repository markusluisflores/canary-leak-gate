import type { Wire } from '../wire';
import { perform } from './send.js';

/** A service worker that sends what the page hands it. The fixture blocks service workers. */
type Ev = {
  data: Wire;
  ports: MessagePort[];
  waitUntil(p: Promise<unknown>): void;
};
const scope = self as unknown as {
  addEventListener(type: string, fn: (e: Ev) => void): void;
  skipWaiting(): Promise<void>;
  clients: { claim(): Promise<void> };
};

scope.addEventListener('install', (e) => e.waitUntil(scope.skipWaiting()));
scope.addEventListener('activate', (e) => e.waitUntil(scope.clients.claim()));
scope.addEventListener('message', (e) => {
  const port = e.ports[0];
  e.waitUntil(
    perform(e.data).then(
      () => port?.postMessage({ ok: true }),
      (err: unknown) => port?.postMessage({ ok: false, error: String(err) }),
    ),
  );
});

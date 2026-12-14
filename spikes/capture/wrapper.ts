// The init-script wrapper under test. It runs before page scripts, copies every outgoing
// body and reports it to a binding. It does not leave the page's requests untouched: fetch is
// sent from a rebuilt Request whose clone is read, which changes what Playwright and sometimes
// the server see (docs/spikes/capture-matrix.md).

export type Wrapped = { api: string; url: string; base64: string };

type Binding = (record: Wrapped) => Promise<void>;

/** Passed to context.addInitScript, so it must not use anything outside its own body. */
export function captureWrapper(bindingName: string): void {
  const scope = window as unknown as Record<string, unknown>;
  const report = scope[bindingName] as Binding;
  const pending = new Set<Promise<void>>();
  // Awaited by the fixture before it closes the page: Blob reads are asynchronous.
  scope.__clgFlush = async () => {
    await Promise.all(pending);
  };

  const toBase64 = (bytes: Uint8Array): string => {
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000)
      binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(binary);
  };
  const track = (job: Promise<void>): void => {
    const done = job.catch(() => {}).finally(() => pending.delete(done));
    pending.add(done);
  };
  const record = (api: string, url: string, body: unknown): void => {
    if (body === null || body === undefined) return;
    const href = new URL(url, document.baseURI).href;
    // Strings are reported at once, so a navigation straight after the send cannot lose them.
    if (typeof body === 'string') {
      track(report({ api, url: href, base64: toBase64(new TextEncoder().encode(body)) }));
      return;
    }
    // Response() takes its own copy of the body now, so later changes by the page do not count.
    const copy = new Response(body as BodyInit).arrayBuffer();
    track(copy.then((b) => report({ api, url: href, base64: toBase64(new Uint8Array(b)) })));
  };

  const nativeFetch = window.fetch;
  window.fetch = function (input: RequestInfo | URL, init?: RequestInit) {
    let request: Request;
    try {
      // One Request is built and sent, and its clone is read: a stream body is teed, not
      // consumed, and a multipart body is read with the boundary that is actually sent.
      request = new Request(input, init);
    } catch {
      return nativeFetch.call(window, input, init);
    }
    const copy = request.clone();
    if (copy.body !== null) {
      track(
        copy
          .arrayBuffer()
          .then((b) =>
            report({ api: 'fetch', url: request.url, base64: toBase64(new Uint8Array(b)) }),
          ),
      );
    }
    return nativeFetch.call(window, request);
  };

  const nativeBeacon = navigator.sendBeacon;
  navigator.sendBeacon = function (url: string | URL, data?: BodyInit | null) {
    if (!(data instanceof ReadableStream)) record('sendBeacon', String(url), data);
    return nativeBeacon.call(navigator, url, data);
  };

  const nativeOpen = XMLHttpRequest.prototype.open;
  const nativeSend = XMLHttpRequest.prototype.send;
  const urls = new WeakMap<XMLHttpRequest, string>();
  XMLHttpRequest.prototype.open = function (
    this: XMLHttpRequest,
    method: string,
    url: string | URL,
    ...rest: unknown[]
  ) {
    urls.set(this, String(url));
    return Reflect.apply(nativeOpen, this, [method, url, ...rest]);
  } as typeof nativeOpen;
  XMLHttpRequest.prototype.send = function (body?: Document | XMLHttpRequestBodyInit | null) {
    // XHR sends a stream as the text "[object ReadableStream]" and a document as markup.
    const serialised =
      body instanceof Document
        ? new XMLSerializer().serializeToString(body)
        : body instanceof ReadableStream
          ? String(body)
          : body;
    record('xhr', urls.get(this) ?? '', serialised);
    return nativeSend.call(this, body);
  };
}

import type { Wire } from '../wire';

const encoder = new TextEncoder();

function bytesOf(p: Wire): Uint8Array<ArrayBuffer> {
  if (p.bodyBase64 !== undefined) {
    const raw = atob(p.bodyBase64);
    return Uint8Array.from(raw, (c) => c.charCodeAt(0));
  }
  return encoder.encode(p.bodyText ?? '');
}

/** Same scheme and port as this script's own origin; only the host changes. */
export function urlFor(p: Wire, scheme = 'http'): string {
  const port = location.port ? `:${location.port}` : '';
  return `${scheme}://${p.host}${port}${p.path}`;
}

/** The body object the entry's `bodyType` names. */
export function makeBody(p: Wire): BodyInit | undefined {
  const type = p.headers['content-type'] ?? '';
  switch (p.bodyType) {
    case 'none':
      return undefined;
    case 'string':
      return p.bodyText ?? new TextDecoder().decode(bytesOf(p));
    case 'blob':
      return new Blob([bytesOf(p)], { type });
    case 'file':
      return new File([bytesOf(p)], 'payload.dat', { type });
    case 'arraybuffer':
      return bytesOf(p).buffer;
    case 'formdata': {
      const form = new FormData();
      form.append(p.formField ?? 'field', p.bodyText ?? '');
      return form;
    }
    case 'urlsearchparams':
      return new URLSearchParams(p.bodyText ?? '');
  }
}

/** Headers a script may set; the Referer is the page's to decide. */
function scriptHeaders(p: Wire): Record<string, string> {
  return Object.fromEntries(
    Object.entries(p.headers).filter(([k]) => k.toLowerCase() !== 'referer'),
  );
}

/** Send one request the way its entry says. Resolves once the browser has finished the send. */
export async function perform(p: Wire): Promise<string> {
  const url = urlFor(p);
  const headers = scriptHeaders(p);
  switch (p.transport) {
    case 'image':
      await new Promise<void>((resolve) => {
        const img = new Image();
        img.onload = img.onerror = () => resolve();
        img.src = url;
      });
      return 'image';
    case 'sendBeacon': {
      const body = makeBody(p);
      if (!navigator.sendBeacon(url, body)) throw new Error('sendBeacon refused the data');
      return 'sendBeacon';
    }
    case 'fetch':
    case 'fetchKeepalive': {
      const init: RequestInit = {
        method: p.method,
        headers,
        keepalive: p.transport === 'fetchKeepalive',
      };
      const body = makeBody(p);
      if (body !== undefined) init.body = body;
      if (p.headers['referer'] !== undefined) init.referrerPolicy = 'unsafe-url';
      await fetch(url, init);
      return p.transport;
    }
    case 'xhr':
      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open(p.method, url);
        for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
        xhr.onload = () => resolve();
        xhr.onerror = () => reject(new Error('xhr failed'));
        xhr.send(makeBody(p) as XMLHttpRequestBodyInit | null | undefined);
      });
      return 'xhr';
  }
}

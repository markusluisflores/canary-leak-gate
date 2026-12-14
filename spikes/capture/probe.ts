// Functions that run inside the probe page (passed to page.evaluate, so each is self-contained).

export type Api = 'sendBeacon' | 'fetch' | 'fetchKeepalive' | 'xhr';
export type BodyKind =
  | 'string'
  | 'blob'
  | 'blobJson'
  | 'file'
  | 'arraybuffer'
  | 'urlsearchparams'
  | 'formdata'
  | 'formdataFile'
  | 'stream';

export type Send = {
  api: Api;
  kind: BodyKind | 'none';
  url: string;
  text: string;
  headers?: Record<string, string>;
  referrerPolicy?: ReferrerPolicy;
};

/** Sends one request and resolves to "sent" or to the name of the error that stopped it. */
export async function send(s: Send): Promise<string> {
  const make = (): BodyInit | null => {
    if (s.kind === 'none') return null;
    if (s.kind === 'string') return s.text;
    if (s.kind === 'blob') return new Blob([s.text], { type: 'text/plain' });
    if (s.kind === 'blobJson') return new Blob([s.text], { type: 'application/json' });
    if (s.kind === 'file') return new File([s.text], 'event.txt', { type: 'text/plain' });
    if (s.kind === 'arraybuffer') return new TextEncoder().encode(s.text).buffer;
    if (s.kind === 'urlsearchparams') return new URLSearchParams({ e: s.text });
    if (s.kind === 'stream') return new Blob([s.text]).stream();
    const form = new FormData();
    if (s.kind === 'formdata') form.append('e', s.text);
    else form.append('e', new Blob([s.text], { type: 'text/plain' }), 'event.txt');
    return form;
  };
  try {
    if (s.api === 'sendBeacon') {
      return navigator.sendBeacon(s.url, make()) ? 'sent' : 'refused';
    }
    if (s.api === 'xhr') {
      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open(s.kind === 'none' ? 'GET' : 'POST', s.url);
        for (const [name, value] of Object.entries(s.headers ?? {}))
          xhr.setRequestHeader(name, value);
        xhr.onload = () => resolve();
        xhr.onerror = () => reject(new Error('xhr error'));
        xhr.send(make() as XMLHttpRequestBodyInit | null);
      });
      return 'sent';
    }
    const init: RequestInit & { duplex?: 'half' } = {
      method: s.kind === 'none' ? 'GET' : 'POST',
      body: make(),
      keepalive: s.api === 'fetchKeepalive',
    };
    if (s.headers) init.headers = s.headers;
    if (s.referrerPolicy) init.referrerPolicy = s.referrerPolicy;
    if (s.kind === 'stream') init.duplex = 'half';
    await fetch(s.url, init);
    return 'sent';
  } catch (error) {
    return error instanceof Error ? error.name : 'error';
  }
}

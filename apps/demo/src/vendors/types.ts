/** One fake third party (or the fake lender's own API), identified by a loopback hostname. */
export type Vendor = {
  /** The catalogue's `vendor` value. */
  name: string;
  host: string;
  /** Where its scripts post; a path-part value is placed under it. */
  basePath: string;
  /** Shown on its pages and in logs; always says it is fictional. */
  brand: string;
};

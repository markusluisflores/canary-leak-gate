# Notes for interpreting entries

- `mime_linebreaks` wraps at 76 characters, joined with CRLF. At 64,
  `blind-mime-base64-postal` would stop being blind.
- `form_field` output is already the whole encoded `key=value` pair. In a `string` or
  `urlsearchparams` body it is sent as is, never encoded again, and `partKey` only names the key.
- With `bodyType: formdata`, `partKey` is the field name and the transform output is its value.

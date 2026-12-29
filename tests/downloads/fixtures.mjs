import { readFileSync } from 'node:fs';

// Excerpts from the three Crychic feed formats, with unrelated metadata omitted.
export function fixture(name) {
  return readFileSync(new URL('./fixtures/' + name, import.meta.url), 'utf8');
}

import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { test } from 'node:test';
import { parse } from 'parse5';

const dist = new URL('../dist/', import.meta.url);
const site = 'https://crychic.moe';

test('Pages receives static headers and no legacy redirects', () => {
  assert.equal(existsSync(new URL('_redirects', dist)), false);
  const headers = readFileSync(new URL('../public/_headers', import.meta.url), 'utf8');
  assert.equal(readFileSync(new URL('_headers', dist), 'utf8'), headers);
});

function* references(node) {
  if (node.attrs) {
    const attrs = Object.fromEntries(node.attrs.map(({ name, value }) => [name, value]));
    if ('href' in attrs) yield attrs.href;
    if ('src' in attrs) yield attrs.src;
    if (attrs.property === 'og:image') yield attrs.content;
    for (const candidate of attrs.srcset?.split(',') ?? []) yield candidate.trim().split(/\s+/)[0];
  }
  for (const child of node.childNodes ?? []) yield* references(child);
}

const pages = readdirSync(dist, { recursive: true }).filter((path) => path.endsWith('.html'));

test('each locale builds a homepage, download page and 404', () => {
  const expected = ['', 'zh-hans/', 'zh-hant/', 'ja/'].flatMap((prefix) => [
    prefix + 'index.html', prefix + 'download/index.html', prefix + '404.html',
  ]);
  assert.deepEqual(pages.sort(), expected.sort());
});

for (const page of pages) {
  test(page + ' resolves every local href, src and srcset to a built file', () => {
    const document = parse(readFileSync(new URL(page, dist), 'utf8'));
    const base = new URL(page.replace(/index\.html$/, ''), site);
    const links = new Set(references(document));
    assert.ok(links.has('/favicon.svg'));
    assert.ok(links.has('/crychic.svg'));
    for (const reference of links) {
      const url = new URL(reference, base);
      if (url.origin !== site) continue;
      const path = url.pathname.endsWith('/') ? url.pathname + 'index.html' : url.pathname;
      const file = new URL('.' + path, dist);
      assert.ok(statSync(file, { throwIfNoEntry: false })?.isFile(), page + ' → ' + reference);
    }
  });
}

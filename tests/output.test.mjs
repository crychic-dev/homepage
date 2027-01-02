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

test('static icons are copied unchanged', () => {
  for (const name of ['favicon.svg', 'favicon.ico', 'apple-touch-icon.png']) {
    assert.deepEqual(readFileSync(new URL(name, dist)), readFileSync(new URL('../public/' + name, import.meta.url)), name);
  }
});

function attributes(node) {
  return Object.fromEntries(node.attrs.map(({ name, value }) => [name, value]));
}

function* references(node) {
  if (node.attrs) {
    const attrs = attributes(node);
    if ('href' in attrs) yield attrs.href;
    if ('src' in attrs) yield attrs.src;
    if (attrs.property === 'og:image') yield attrs.content;
    for (const candidate of attrs.srcset?.split(',') ?? []) yield candidate.trim().split(/\s+/)[0];
  }
  for (const child of node.childNodes ?? []) yield* references(child);
}

const pages = readdirSync(dist, { recursive: true }).filter((path) => path.endsWith('.html'));

test('each locale builds a homepage, download page, verify page and 404', () => {
  const expected = ['', 'zh-hans/', 'zh-hant/', 'ja/'].flatMap((prefix) => [
    prefix + 'index.html', prefix + 'download/index.html', prefix + 'verify/index.html', prefix + '404.html',
  ]);
  assert.deepEqual(pages.sort(), expected.sort());
});

for (const page of pages) {
  const document = parse(readFileSync(new URL(page, dist), 'utf8'));
  const html = document.childNodes.find((node) => node.tagName === 'html');
  const head = html.childNodes.find((node) => node.tagName === 'head');

  test(page + ' loads the download styles only on the download route', () => {
    const css = head.childNodes.map((node) => {
      if (node.tagName === 'style') return node.childNodes.map((child) => child.value).join('');
      if (node.tagName !== 'link') return '';
      const { rel, href } = attributes(node);
      return rel === 'stylesheet' ? readFileSync(new URL('.' + href, dist), 'utf8') : '';
    }).join('');
    assert.equal(css.includes('#downloads'), page.endsWith('download/index.html'));
    assert.equal(css.includes('#verify'), page.endsWith('verify/index.html'));
  });

  test(page + ' links the fallback, SVG and touch icons', () => {
    const icons = head.childNodes.filter((node) => node.tagName === 'link')
      .map(attributes)
      .filter(({ rel }) => rel === 'icon' || rel === 'apple-touch-icon');
    assert.deepEqual(icons, [
      { rel: 'icon', href: '/favicon.ico', sizes: '32x32' },
      { rel: 'icon', href: '/favicon.svg', type: 'image/svg+xml' },
      { rel: 'apple-touch-icon', href: '/apple-touch-icon.png', sizes: '180x180' },
    ]);
  });

  test(page + ' resolves every local href, src and srcset to a built file', () => {
    const base = new URL(page.replace(/index\.html$/, ''), site);
    const links = new Set(references(document));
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

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parse } from 'parse5';
import { messages } from '../src/i18n/index.ts';

const routes = { en: '/', 'zh-Hans': '/zh-hans/', 'zh-Hant': '/zh-hant/', ja: '/ja/' };
const site = 'https://crychic.moe';

test('every locale has exactly the English keys and nonempty translations', () => {
  assert.deepEqual(Object.keys(messages).sort(), Object.keys(routes).sort());
  for (const [locale, copy] of Object.entries(messages)) {
    assert.deepEqual(Object.keys(copy).sort(), Object.keys(messages.en).sort(), locale);
    for (const [key, value] of Object.entries(copy)) {
      assert.ok(value.trim(), locale + ': ' + key);
    }
  }
});

function elements(page) {
  const errors = [];
  const html = readFileSync(new URL('../dist' + page, import.meta.url), 'utf8');
  const document = parse(html, { onParseError: (error) => errors.push(error.code) });
  assert.deepEqual(errors, [], page);
  const tags = [];
  function visit(node) {
    if (node.tagName) {
      const attrs = Object.fromEntries(node.attrs.map(({ name, value }) => [name, value]));
      const text = node.childNodes.filter((child) => child.nodeName === '#text').map((child) => child.value).join('');
      tags.push({ tag: node.tagName, attrs, text });
    }
    node.childNodes?.forEach(visit);
  }
  visit(document);
  return (name, attrs = {}) => tags.filter((node) =>
    node.tag === name && Object.entries(attrs).every(([key, value]) => node.attrs[key] === value)
  );
}

for (const [locale, path] of Object.entries(routes)) {
  const copy = messages[locale];
  test(path + ' has localized chrome and reciprocal SEO links', () => {
    const find = elements(path + 'index.html');
    assert.equal(find('html')[0].attrs.lang, locale);
    assert.equal(find('h1').length, 1);
    assert.equal(find('title')[0].text, copy.title);
    assert.equal(find('meta', { name: 'description' })[0].attrs.content, copy.description);
    assert.deepEqual(find('link', { rel: 'canonical' }).map(({ attrs }) => attrs.href), [site + path]);
    const alternates = find('link', { rel: 'alternate' });
    assert.equal(alternates.length, 5);
    for (const [lang, url] of Object.entries({ ...routes, 'x-default': '/' })) {
      assert.equal(alternates.filter(({ attrs }) => attrs.hreflang === lang && attrs.href === site + url).length, 1);
    }
    for (const [lang, url] of Object.entries(routes)) {
      const [link] = find('a', { hreflang: lang, lang, href: url });
      assert.equal(link.text, messages[lang].languageName);
      assert.equal(link.attrs['aria-current'], lang === locale ? 'true' : undefined);
    }
    assert.equal(find('button', { popovertarget: 'languages' })[0].text, copy.languageName);
    assert.equal(find('ul', { id: 'languages' })[0].attrs['aria-label'], copy.language);
    for (const label of [copy.source, copy.issues, copy.license]) {
      assert.ok(find('a').some((link) => link.text === label), label);
    }
  });

  test(path + '404.html is localized, excluded from indexing and links home', () => {
    const find = elements(path + '404.html');
    assert.equal(find('html')[0].attrs.lang, locale);
    assert.equal(find('h1')[0].text, copy.notFound);
    assert.equal(find('meta', { name: 'robots' })[0].attrs.content, 'noindex');
    assert.equal(find('link', { rel: 'canonical' }).length, 0);
    assert.equal(find('link', { rel: 'alternate' }).length, 0);
    assert.ok(find('a', { href: path }).some((link) => link.text === copy.backHome));
  });
}

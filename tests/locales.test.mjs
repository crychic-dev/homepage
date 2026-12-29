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
    assert.deepEqual(Object.keys(copy.downloadMessages).sort(), Object.keys(messages.en.downloadMessages).sort(), locale);
    const { downloadMessages, ...labels } = copy;
    for (const [key, value] of Object.entries({ ...labels, ...downloadMessages })) {
      for (const text of [value].flat()) {
        assert.ok(text.trim(), locale + ': ' + key);
      }
    }
    assert.deepEqual(downloadMessages.unavailable.match(/\{\w+\}/g).sort(), ['{channel}', '{platform}']);
    assert.deepEqual(downloadMessages.chooseArch.match(/\{\w+\}/g), ['{platform}']);
  }
});

function textContent(node) {
  return node.nodeName === '#text' ? node.value : node.childNodes?.map(textContent).join('') ?? '';
}

function elements(page) {
  const errors = [];
  const html = readFileSync(new URL('../dist' + page, import.meta.url), 'utf8');
  const document = parse(html, { onParseError: (error) => errors.push(error.code) });
  assert.deepEqual(errors, [], page);
  const tags = [];
  function visit(node) {
    if (node.tagName) {
      const attrs = Object.fromEntries(node.attrs.map(({ name, value }) => [name, value]));
      tags.push({ tag: node.tagName, attrs, text: textContent(node) });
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
  for (const suffix of ['', 'download/']) {
    const page = path + suffix;
    test(page + ' has localized chrome and reciprocal SEO links', () => {
      const find = elements(page + 'index.html');
      const title = suffix ? copy.downloadTitle : copy.title;
      const description = suffix ? copy.downloadDescription : copy.description;
      const [nav] = find('a', { class: 'flat', href: path + 'download/' });
      assert.equal(nav.text, copy.downloads);
      assert.equal(nav.attrs['aria-current'], suffix ? 'page' : undefined);
      assert.equal(find('a', { class: 'brand' })[0].attrs.href, path);
      assert.equal(find('html')[0].attrs.lang, locale);
      assert.equal(find('h1').length, 1);
      assert.equal(find('title')[0].text, title);
      assert.equal(find('meta', { name: 'description' })[0].attrs.content, description);
      const preview = {
        'og:type': 'website',
        'og:title': title,
        'og:description': description,
        'og:url': site + page,
        'og:image': site + '/screenshots/hero-light.webp',
        'og:image:alt': copy.heroScreenshotAlt,
      };
      for (const [property, content] of Object.entries(preview)) {
        assert.deepEqual(find('meta', { property }).map(({ attrs }) => attrs.content), [content], property);
      }
      assert.deepEqual(find('link', { rel: 'canonical' }).map(({ attrs }) => attrs.href), [site + page]);
      const alternates = find('link', { rel: 'alternate' });
      assert.equal(alternates.length, 5);
      for (const [lang, url] of Object.entries({ ...routes, 'x-default': '/' })) {
        assert.equal(alternates.filter(({ attrs }) => attrs.hreflang === lang && attrs.href === site + url + suffix).length, 1);
      }
      for (const [lang, url] of Object.entries(routes)) {
        const [link] = find('a', { hreflang: lang, lang, href: url + suffix });
        assert.equal(link.text, messages[lang].languageName);
        assert.equal(link.attrs['aria-current'], lang === locale ? 'true' : undefined);
      }
      assert.equal(find('button', { popovertarget: 'languages' })[0].text, copy.languageName);
      assert.equal(find('ul', { id: 'languages' })[0].attrs['aria-label'], copy.language);
      for (const label of [copy.source, copy.issues, copy.license]) {
        assert.ok(find('a').some((link) => link.text === label), label);
      }
    });
  }

  test(path + ' has a complete static hero, a stable heading name and working link targets', () => {
    const find = elements(path + 'index.html');
    const [heading] = find('h1');
    const separator = locale === 'en' ? ' ' : '';
    assert.ok(heading.text.startsWith(copy.heroPrefix));
    assert.equal(heading.attrs['aria-label'], copy.heroPrefix + separator + copy.heroPhrases[2]);
    const [animation] = find('span', { 'data-typewriter': '' });
    assert.equal(animation.attrs['aria-hidden'], 'true');
    const phrases = find('span', { class: 'phrase' });
    assert.deepEqual(phrases.map(({ text }) => text), copy.heroPhrases);
    assert.deepEqual(phrases.map(({ attrs }) => 'data-current' in attrs), [false, false, true]);
    assert.equal(find('p')[0].text, copy.heroSubtitle);
    assert.equal(find('a', { class: 'flat suggested-action', href: path + 'download/' })[0].text, copy.getCrychic);
    assert.equal(find('section', { id: 'downloads' }).length, 0);
    const scripts = find('script');
    assert.equal(scripts.length, 1);
    assert.match(scripts[0].text, /data-typewriter/);
    assert.doesNotMatch(scripts[0].text, /fetch\(|api\/releases/);
    const sources = find('a', { href: 'https://github.com/crychic-dev/crychic' });
    assert.equal(sources.filter(({ text }) => text === copy.source).length, 2);
  });

  test(path + ' has local light and dark hero images with localized alt text and reserved dimensions', () => {
    const find = elements(path + 'index.html');
    assert.equal(find('picture').length, 1);
    assert.equal(find('source', {
      media: '(prefers-color-scheme: dark)', srcset: '/screenshots/hero-dark.webp', type: 'image/webp',
    }).length, 1);
    assert.equal(find('img', {
      src: '/screenshots/hero-light.webp', width: '2559', height: '1439',
      fetchpriority: 'high', decoding: 'async', alt: copy.heroScreenshotAlt,
    }).length, 1);
    if (locale !== 'en') assert.notEqual(copy.heroScreenshotAlt, messages.en.heroScreenshotAlt);
  });

  test(path + 'download/ has all five install rows, local guides and a progressive channel picker', () => {
    const find = elements(path + 'download/index.html');
    assert.equal(find('picture').length, 0);
    assert.equal(find('script').length, 1);
    const section = find('section', { id: 'downloads' })[0];
    assert.equal(find('h1', { id: section.attrs['aria-labelledby'] })[0].text, copy.downloadTitle);
    assert.deepEqual(JSON.parse(section.attrs['data-messages']), copy.downloadMessages);
    assert.equal(find('select', { 'aria-label': copy.channel, hidden: '' }).length, 1);
    assert.deepEqual(find('option').map(({ attrs, text }) => [attrs.value, text]), [
      ['stable', copy.stable], ['beta', copy.beta], ['canary', copy.canary],
    ]);
    const systems = {
      linux: ['Linux', 'AppImage', 'deb', 'pacman', 'Flatpak', 'Nix'],
      windows: ['Windows', copy.installer, 'Scoop'],
      macos: ['macOS', 'Apple Silicon', 'DMG', 'Homebrew', 'Nix'],
      android: ['Android', 'APK', 'F-Droid'],
      ios: ['iOS', 'IPA', 'AltStore', 'SideStore'],
    };
    assert.equal(find('details').length, 5);
    assert.equal(find('summary').length, 5);
    for (const [id, names] of Object.entries(systems)) {
      const row = find('details', { 'data-platform': id })[0];
      for (const name of [...names, copy.installGuide]) assert.ok(row.text.includes(name), name);
    }
    const repo = 'https://github.com/crychic-dev/crychic';
    const suffix = locale === 'en' ? '' : '.' + locale;
    for (const file of [...Object.keys(systems), 'debian', 'arch', 'flatpak', 'nixos']) {
      const href = repo + '/blob/main/docs/install/' + file + suffix + '.md';
      assert.equal(find('a', { href }).length, 1, href);
    }
    assert.equal(find('a', { href: repo + '/releases' })[0].text, copy.githubReleases);
  });

  test(path + '404.html is localized, excluded from indexing and links home', () => {
    const find = elements(path + '404.html');
    assert.equal(find('html')[0].attrs.lang, locale);
    assert.equal(find('h1')[0].text, copy.notFound);
    assert.equal(find('meta', { name: 'robots' })[0].attrs.content, 'noindex');
    assert.ok(!find('meta').some(({ attrs }) => attrs.property?.startsWith('og:')));
    assert.equal(find('link', { rel: 'canonical' }).length, 0);
    assert.equal(find('link', { rel: 'alternate' }).length, 0);
    assert.ok(find('a', { href: path }).some((link) => link.text === copy.backHome));
  });
}

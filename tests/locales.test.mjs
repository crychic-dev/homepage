import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { parse, serializeOuter } from 'parse5';
import { messages } from '../src/i18n/index.ts';
import { channels } from '../src/lib/downloads/types.ts';
import { installCatalog } from '../src/lib/downloads/server/catalog.ts';

const routes = { en: '/', 'zh-Hans': '/zh-hans/', 'zh-Hant': '/zh-hant/', ja: '/ja/' };
const site = 'https://crychic.moe';

test('every locale has exactly the English keys and nonempty translations', () => {
  assert.deepEqual(Object.keys(messages).sort(), Object.keys(routes).sort());
  for (const [locale, copy] of Object.entries(messages)) {
    assert.deepEqual(Object.keys(copy).sort(), Object.keys(messages.en).sort(), locale);
    assert.deepEqual(Object.keys(copy.downloadMessages).sort(), Object.keys(messages.en.downloadMessages).sort(), locale);
    assert.deepEqual(Object.keys(copy.verify).sort(), Object.keys(messages.en.verify).sort(), locale);
    const { install, downloadMessages, verify, ...labels } = copy;
    assert.deepEqual(Object.keys(install).sort(), Object.keys(messages.en.install).sort(), locale);
    for (const [key, value] of Object.entries({ ...labels, ...downloadMessages, ...install, ...verify })) {
      for (const text of [value].flat()) {
        assert.ok(text.trim(), locale + ': ' + key);
      }
    }
    assert.deepEqual(downloadMessages.unavailable.match(/\{\w+\}/g).sort(), ['{channel}', '{platform}']);
    for (const [key, value] of Object.entries(install)) {
      assert.deepEqual(value.match(/\{\w+\}/g), messages.en.install[key].match(/\{\w+\}/g), key);
    }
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
      tags.push({ tag: node.tagName, attrs, text: textContent(node), content: node.content, children: node.childNodes });
    }
    node.childNodes?.forEach(visit);
  }
  visit(document);
  return (name, attrs = {}) => tags.filter((node) =>
    node.tag === name && Object.entries(attrs).every(([key, value]) => node.attrs[key] === value)
  );
}

function visit(page, languages, localStorage, search = '?channel=beta') {
  const find = elements(page);
  const links = find('link', { rel: 'alternate' }).map(({ attrs }) => attrs)
    .filter(link => link.hreflang !== 'x-default');
  const choices = find('a').filter(({ attrs }) => attrs.hreflang).map(({ attrs }) => ({
    ...attrs,
    addEventListener(event, handler) { this[event] = handler; },
  }));
  const description = find('meta', { name: 'description' })[0]?.attrs;
  const root = { lang: find('html')[0].attrs.lang, dataset: {} };
  const document = {
    documentElement: root,
    title: find('title')[0].text,
    body: { replaceChildren(content) { this.content = content; } },
    querySelectorAll: selector => selector === '#languages a' ? choices : links,
    querySelector(selector) {
      if (selector === 'meta[name="description"]') return description;
      const template = find('template').find(({ attrs }) => selector === 'template[lang="' + attrs.lang + '"]');
      if (!template) return null;
      const { attrs, content } = template;
      return { content, dataset: { title: attrs['data-title'], description: attrs['data-description'] } };
    },
  };
  const location = { search, hash: '#appimage' };
  for (const { attrs, text } of find('script')) {
    if (!attrs.type) runInNewContext(text, { document, navigator: { languages }, localStorage, location, URLSearchParams });
  }
  assert.equal(root.dataset.homeLocale, undefined);
  return { locale: root.lang, choices, document, description };
}

test('only the root selects a language from browser preferences and Chinese script', () => {
  const storage = { getItem: () => null };
  for (const [tags, locale] of [
    [['fr', 'ja-JP', 'zh-CN'], 'ja'],
    [['zh'], 'zh-Hans'], [['zh-SG'], 'zh-Hans'], [['zh-Hans-TW'], 'zh-Hans'],
    [['zh-TW'], 'zh-Hant'], [['zh-HK'], 'zh-Hant'], [['zh-Hant-CN'], 'zh-Hant'],
    [['en-US', 'ja'], 'en'], [['fr'], 'en'],
  ]) {
    const view = visit('/index.html', tags, storage);
    assert.equal(view.locale, locale, tags.join());
    assert.equal(view.document.title, messages[locale].title);
    assert.equal(view.description.content, messages[locale].description);
    if (locale === 'en') {
      assert.equal(view.document.body.content, undefined);
    } else {
      const expected = elements(routes[locale] + 'index.html')('body')[0].children;
      const rows = nodes => nodes.filter(node => ['header', 'main', 'footer'].includes(node.tagName)).map(serializeOuter);
      assert.deepEqual(rows(view.document.body.content.childNodes), rows(expected));
    }
  }
});

test('manual choices override detection on the root and leave direct links alone', () => {
  const saved = new Map();
  const storage = { getItem: key => saved.get(key), setItem: (key, value) => saved.set(key, value) };
  const open = page => visit(page, ['ja'], storage);
  const { choices } = open('/ja/index.html');
  choices.find(link => link.hreflang === 'zh-Hant').click();
  assert.equal(open('/index.html').locale, 'zh-Hant');
  for (const [locale, path] of Object.entries(routes)) {
    for (const file of ['index.html', 'download/index.html', 'verify/index.html', '404.html']) {
      if (path + file === '/index.html') continue;
      const view = open(path + file);
      assert.equal(view.locale, locale);
      assert.equal(view.document.body.content, undefined);
    }
  }
  choices.find(link => link.hreflang === 'en').click();
  assert.equal(open('/index.html').locale, 'en');
});

test('blocked storage still allows switching back to English', () => {
  const blocked = () => { throw new Error('storage disabled'); };
  const storage = { getItem: blocked, setItem: blocked };
  assert.equal(visit('/index.html', ['ja'], storage).locale, 'ja');
  const english = visit('/ja/index.html', ['ja'], storage).choices.find(link => link.hreflang === 'en');
  english.click();
  assert.equal(english.hash, '#appimage');
  assert.equal(new URLSearchParams(english.search).get('channel'), 'beta');
  assert.equal(visit('/index.html', ['ja'], storage, english.search).locale, 'en');
});

for (const [locale, path] of Object.entries(routes)) {
  const copy = messages[locale];
  for (const file of ['index.html', 'download/index.html', 'verify/index.html', '404.html']) {
    test(path + file + ' has three layout rows and a shared, localized footer', () => {
      const find = elements(path + file);
      const [body] = find('body');
      const rows = body.children.filter((node) => !['template', 'script'].includes(node.tagName) && (node.tagName || node.value?.trim()));
      assert.deepEqual(rows.map((node) => node.tagName), ['header', 'main', 'footer']);
      const [header, , footer] = rows.map((row) => row.childNodes.find((node) => node.tagName));
      for (const inner of [header, footer]) {
        assert.ok(inner.attrs.some(({ name, value }) => name === 'class' && value === 'window-width'));
      }
      const links = footer.childNodes.filter((node) => node.tagName === 'a');
      assert.deepEqual(links.map(textContent), [copy.verifyLink, copy.issues, copy.license]);
    });
  }

  for (const suffix of ['', 'download/', 'verify/']) {
    const page = path + suffix;
    test(page + ' has localized chrome and reciprocal SEO links', () => {
      const find = elements(page + 'index.html');
      const title = suffix === 'download/' ? copy.downloadTitle : suffix === 'verify/' ? copy.verifyTitle : copy.title;
      const description = suffix === 'download/' ? copy.downloadDescription : suffix === 'verify/' ? copy.verifyDescription : copy.description;
      const [nav] = find('a', { class: 'flat', href: path + 'download/' });
      assert.equal(nav.text, copy.downloads);
      assert.equal(nav.attrs['aria-current'], suffix === 'download/' ? 'page' : undefined);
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
      for (const label of [copy.source, copy.verifyLink, copy.issues, copy.license]) {
        assert.ok(find('a').some((link) => link.text === label), label);
      }
    });
  }

  test(path + ' has a complete static hero, a stable heading name and working link targets', () => {
    const find = elements(path + 'index.html');
    const [heading] = find('h1');
    assert.ok(heading.text.startsWith(copy.heroPrefix));
    assert.equal(heading.attrs['aria-label'], copy.heroClosing);
    const [animation] = find('span', { 'data-typewriter': '' });
    assert.equal(animation.attrs['aria-hidden'], 'true');
    const stages = find('span', { class: 'stage' });
    assert.equal(stages.length, 2);
    const phrases = find('span', { class: 'phrase' });
    assert.deepEqual(phrases.map(({ text }) => text), [...copy.heroPhrases, copy.heroClosing]);
    assert.deepEqual(phrases.map(({ attrs }) => 'data-current' in attrs), [false, false, false, false, true]);
    assert.equal(find('p')[0].text, copy.heroSubtitle);
    assert.equal(find('a', { class: 'flat suggested-action', href: path + 'download/' })[0].text, copy.getCrychic);
    assert.equal(find('section', { id: 'downloads' }).length, 0);
    const scripts = find('script').filter(({ attrs }) => attrs.type === 'module');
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

  test(path + 'download/ renders five systems and all installation methods without JavaScript', () => {
    const find = elements(path + 'download/index.html');
    assert.equal(find('picture').length, 0);
    const section = find('section', { id: 'downloads' })[0];
    assert.equal(find('h1', { id: section.attrs['aria-labelledby'] })[0].text, copy.downloadTitle);
    assert.deepEqual(JSON.parse(section.attrs['data-messages']), copy.downloadMessages);
    assert.equal(find('select', { id: 'channel', 'aria-label': copy.channel }).length, 1);
    for (const channel of channels) assert.equal(find('option', { value: channel })[0].text, copy[channel]);
    const catalog = installCatalog('stable');
    assert.deepEqual(find('a').filter(({ attrs }) => attrs['data-os']).map(({ attrs }) => attrs['data-os']),
      ['linux', 'macos', 'windows', 'android', 'ios']);
    assert.equal(find('article').length, Object.values(catalog).flat().length);
    assert.equal(find('select', { id: 'linux-method', 'aria-label': copy.install.method }).length, 1);
    for (const [os, methods] of Object.entries(catalog)) {
      assert.equal(find('section', { id: os, 'data-platform': os }).length, 1);
      for (const { id, artifact } of methods) {
        const [article] = find('article', { id });
        assert.ok(!('hidden' in article.attrs));
        const label = find('a', { 'data-method': id, href: '#' + id })[0].text;
        assert.equal(label, find('h3', { id: article.attrs['aria-labelledby'] })[0].text);
        if (os === 'linux') assert.equal(find('option', { value: id })[0].text, label);
        if (artifact) {
          const [container] = find('div', { 'data-artifact': artifact });
          const fallback = container.children.find((node) => node.tagName === 'div');
          const link = fallback.childNodes.find((node) => node.tagName === 'a');
          const attrs = Object.fromEntries(link.attrs.map(({ name, value }) => [name, value]));
          assert.equal(attrs.href, 'https://github.com/crychic-dev/crychic/releases');
          assert.equal(attrs.class, 'flat suggested-action', id);
          assert.equal(textContent(link), copy.install.releases);
        }
      }
    }
    assert.equal(find('div', { class: 'command' }).length, find('button', { 'aria-label': copy.install.copy }).length);
    assert.ok(!find('a').some(({ attrs }) => attrs.href?.includes('/docs/install/')));
    assert.equal(find('template').length, channels.length);
  });

  test(path + 'download/ links maintenance guides and shows short update notes inline', () => {
    const find = elements(path + 'download/index.html');
    const inline = ['fdroid', 'altstore', 'sidestore', 'apk', 'ipa', 'tarball'];
    for (const { attrs: { id } } of find('article')) {
      const [row] = find('div', { id: id + '-links' });
      assert.ok(row, id);
      const [summary] = row.children.filter((node) => node.tagName === 'p');
      if (['appimage', 'debian', 'dmg', 'homebrew', 'setup'].includes(id)) {
        assert.equal(textContent(summary), copy.install.selfUpdating, id);
      }
      if (inline.includes(id)) assert.ok(textContent(summary).trim(), id);
      const actions = inline.includes(id) ? ['uninstall'] : ['update', 'uninstall'];
      for (const action of actions) {
        const target = id + '-' + action;
        const [link] = find('a', { href: '#' + target });
        const [panel] = find('section', { id: target, 'aria-labelledby': link.attrs.id, tabindex: '-1' });
        assert.ok(panel.text.trim(), target);
        if (action === 'update') assert.doesNotMatch(panel.text, /sudo rm |uninstall |removerepo/);
      }
    }
    const guide = (id) => find('section', { id })[0].text;
    assert.ok(guide('appimage-update').includes(copy.install.channelPath));
    assert.ok(find('div', { id: 'fdroid-links' })[0].text.includes('F-Droid'));
    assert.ok(guide('nixos-update').includes('npins update crychic'));
    assert.ok(guide('nix-darwin-update').includes('nix flake update crychic'));
    assert.ok(guide('debian-uninstall').includes('/etc/apt/keyrings/crychic.gpg'));
    assert.ok(guide('arch-uninstall').includes('/etc/pacman.conf'));
    for (const channel of channels) {
      const commands = find('code', { 'data-channel': channel }).map(({ text }) => text);
      assert.ok(commands.includes('sudo zypper removerepo crychic-' + channel));
      const gentoo = 'net-im/crychic-bin' + (channel === 'stable' ? '' : '-' + channel);
      assert.ok(commands.some((text) => text.endsWith('sudo emerge ' + gentoo)));
      assert.ok(commands.some((text) => text.endsWith('sudo emerge --update ' + gentoo)));
      assert.ok(commands.includes('brew uninstall --cask crychic-dev/tap/crychic' + (channel === 'stable' ? '' : '@' + channel)));
    }
  });

  test(path + 'download/ offers direct architecture links for Windows and Linux packages only', () => {
    const find = elements(path + 'download/index.html');
    assert.equal(find('select', { 'data-arch': '' }).length, 0);
    const menus = find('div', { popover: '', 'aria-label': copy.install.arch });
    assert.equal(menus.length, 8);
    for (const kind of ['appimage', 'deb', 'pacman', 'setup', 'tarball', 'rpm-dnf', 'rpm-zypper', 'xbps']) {
      const id = 'architectures-' + kind;
      const [trigger] = find('button', { popovertarget: id });
      const [menu] = find('div', { id, popover: '', 'aria-label': copy.install.arch });
      const [action] = find('a', { 'data-download': '', 'aria-describedby': 'file-' + kind });
      assert.equal(trigger.text.trim(), action.text.trim());
      assert.ok(trigger.attrs['aria-label'].includes(copy.install.arch));
      const links = menu.children.filter((node) => node.tagName === 'a');
      assert.deepEqual(links.map((node) => node.attrs.find(({ name }) => name === 'data-arch').value), ['x64', 'arm64']);
      assert.deepEqual(links.map(textContent), ['x64', 'ARM64']);
    }
  });

  test(path + 'download/ links each localized action to its own version and size', () => {
    const find = elements(path + 'download/index.html');
    const formats = { appimage: 'AppImage', deb: '.deb', pacman: 'pacman', tarball: '.tar.gz',
      'rpm-dnf': 'RPM', 'rpm-zypper': 'RPM', txz: '.txz', xbps: 'XBPS', setup: 'EXE', dmg: 'DMG', apk: 'APK', ipa: 'IPA' };
    for (const [kind, format] of Object.entries(formats)) {
      const id = 'file-' + kind;
      const [action] = find('a', { 'data-download': '', 'aria-describedby': id });
      const label = copy.install.downloadFile.replace('{format}', format);
      assert.equal(action.attrs['aria-label'], label);
      assert.equal(action.text.trim(), label);
      const [info] = find('div', { id });
      assert.equal(info.attrs.class, 'file-info');
      assert.ok(info.children.some((child) => child.tagName === 'small'));
    }
    for (const [method, count] of Object.entries({ debian: 2, arch: 3, 'rpm-dnf': 2, 'rpm-zypper': 2, nixos: 3, void: 2, slackware: 2, 'nix-darwin': 2 })) {
      const paths = find('input', { type: 'radio', name: method });
      assert.equal(paths.length, count, method);
      assert.deepEqual(paths.map(({ attrs }) => 'checked' in attrs), paths.map((_, index) => index === 0), method);
    }
    for (const name of [copy.install.repository, '.deb', 'pacman', 'AUR', 'flake.nix', 'default.nix', 'npins']) {
      assert.ok(find('label').some(({ text }) => text.trim() === name), name);
    }
    assert.doesNotMatch(find('section', { id: 'downloads' })[0].text, /·/);
  });

  test(path + 'download/ contains the catalog commands and sources for all three channels', () => {
    const find = elements(path + 'download/index.html');
    for (const channel of channels) {
      const blocks = find('code').filter(({ attrs }) => !attrs['data-channel'] || attrs['data-channel'] === channel);
      const values = new Set(blocks.map(({ text }) => text));
      for (const method of Object.values(installCatalog(channel)).flat()) {
        for (const command of Object.values(method.commands ?? {})) assert.ok(values.has(command), method.id + ': ' + command);
        if (method.source) {
          assert.equal(find('a', { href: method.source.openUrl, 'data-channel': channel }).length, 1);
          if (method.id === 'flatpak') {
            const [ref] = find('a', { href: method.source.manualUrl, 'data-channel': channel });
            assert.equal(ref.text.trim(), copy.install.downloadFile.replace('{format}', '.flatpakref'));
          }
          assert.ok(values.has(method.source.manualUrl));
          if (method.source.fingerprint) assert.ok(values.has(method.source.fingerprint));
          if (method.source.qrUrl) {
            const [template] = find('template', { 'data-qr': channel });
            const image = template.content.childNodes.find((node) => node.tagName === 'img');
            assert.deepEqual(Object.fromEntries(image.attrs.map(({ name, value }) => [name, value])), {
              'data-channel': channel, src: method.source.qrUrl, width: '490', height: '490', loading: 'lazy', alt: copy.install.scanQR,
            });
            assert.equal(find('img', { src: method.source.qrUrl }).length, 0, 'QR must be inert until published');
          }
        }
      }
    }
  });

  test(path + 'verify/ renders provenance checks, flake targets, trust boundary and signing keys', () => {
    const find = elements(path + 'verify/index.html');
    const section = find('section', { id: 'verify' })[0];
    assert.equal(find('h1', { id: section.attrs['aria-labelledby'] })[0].text, copy.verify.heading);
    assert.equal(find('div', { class: 'zone' }).length, 1);
    assert.equal(find('div', { class: 'zone zone-sign' }).length, 1);
    assert.equal(find('tbody').length, 2);
    assert.equal(find('tbody')[0].children.filter((n) => n.tagName === 'tr').length, 7);
    assert.equal(find('tbody')[1].children.filter((n) => n.tagName === 'tr').length, 5);
    assert.equal(find('div', { class: 'command' }).length, find('button', { 'aria-label': copy.install.copy }).length);
    const codes = find('code').map(({ text }) => text);
    assert.ok(codes.includes('gh attestation verify <file> --repo crychic-dev/crychic'));
    assert.ok(codes.includes('38EA AC94 6801 6352 55F3 CCA0 BD1A 3F59 8ECA B5B4'));
    assert.ok(codes.includes('1cac13071b543bc49337f9bef33c997544811b71e34f4664431d477ca4c0bb44'));
    assert.ok(codes.includes('CD9AB1E2DB893D4822B4419FB3426B9CA7CBFCF857F0F4CC29C202C274FFA173'));
    assert.ok(codes.includes('crychic.cachix.org-1:4m+TnbPI+CZ0NxH4elwl8YWX/9HdtwnvxgDVUdrw0cI='));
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

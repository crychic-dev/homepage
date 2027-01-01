import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { linuxInstallCommand } from '../../src/lib/downloads/release-file.ts';
import { installCatalog } from '../../src/lib/downloads/server/catalog.ts';
import { parseDesktop } from '../../src/lib/downloads/feeds.ts';
import { channels, platforms } from '../../src/lib/downloads/types.ts';
import { fixture } from './fixtures.mjs';

const updates = 'https://updates.crychic.moe/';
const redirect = 'https://redirect.crychic.moe/';
const repo = 'https://github.com/crychic-dev/crychic';
const methods = {
  linux: ['flatpak', 'appimage', 'debian', 'arch', 'rpm-dnf', 'rpm-zypper', 'nixos', 'gentoo', 'void', 'slackware', 'tarball'],
  macos: ['dmg', 'homebrew', 'nix-darwin'],
  windows: ['setup', 'scoop'],
  android: ['fdroid', 'apk'],
  ios: ['altstore', 'sidestore', 'ipa'],
};

for (const channel of channels) {
  const catalog = installCatalog(channel);
  const entries = Object.values(catalog).flat();
  const byId = Object.fromEntries(entries.map((method) => [method.id, method]));

  test(channel + ' covers all 13 topics, default methods and direct alternatives', () => {
    for (const platform of platforms) {
      assert.deepEqual(catalog[platform].map(({ id }) => id), methods[platform]);
    }
    assert.equal(new Set(entries.map(({ topic }) => topic)).size, 13);
    assert.deepEqual(Object.fromEntries(entries.filter((m) => m.artifact).map((m) => [m.id, m.artifact])), {
      appimage: 'appimage', debian: 'deb', arch: 'pacman', 'rpm-dnf': 'rpm', 'rpm-zypper': 'rpm',
      void: 'xbps', slackware: 'txz', tarball: 'tarball',
      dmg: 'dmg', setup: 'setup', apk: 'apk', ipa: 'ipa',
    });
    for (const method of catalog.macos) assert.ok(method.notes.includes('appleSilicon'));
    assert.ok(byId.dmg.notes.includes('unnotarized'));
    for (const method of catalog.ios) assert.ok(method.notes.includes('freeAccountRefresh7Days'));
    for (const method of catalog.android) assert.ok(method.notes.includes('android10Arm64'));
  });

  test(channel + ' has matching Flatpak, F-Droid and iOS one-click and manual sources', () => {
    const ref = updates + 'flatpak/' + channel + '.flatpakref';
    assert.equal(byId.flatpak.commands.install, 'flatpak install --user ' + ref);
    assert.deepEqual(byId.flatpak.source, {
      openUrl: redirect + 'flatpak+https/updates.crychic.moe/flatpak/' + channel + '.flatpakref', manualUrl: ref,
    });
    const fdroid = byId.fdroid.source;
    const base = updates + 'fdroid/' + channel + '/repo';
    assert.equal(fdroid.fingerprint, 'CD9AB1E2DB893D4822B4419FB3426B9CA7CBFCF857F0F4CC29C202C274FFA173');
    assert.equal(fdroid.manualUrl, base + '?fingerprint=' + fdroid.fingerprint);
    assert.equal(fdroid.qrUrl, base + '/index.png');
    assert.equal(fdroid.openUrl, redirect + 'fdroidrepos/' + fdroid.manualUrl.slice('https://'.length));
    for (const store of ['altstore', 'sidestore']) {
      const manualUrl = updates + 'altstore/' + channel + '.json';
      assert.deepEqual(byId[store].source, { manualUrl, openUrl: redirect + store + '/source?url=' + manualUrl });
    }
  });

  test(channel + ' scopes every package manager and keeps independent sources explicit', () => {
    const sources = {
      debian: ['apt', 'crychic.gpg', 'crychic.sources'], arch: ['arch', 'crychic.asc', 'crychic.conf'],
      'rpm-dnf': ['rpm', 'crychic.repo'], 'rpm-zypper': ['rpm', 'crychic.repo'],
      void: ['xbps'], slackware: ['slackware', ''], scoop: ['scoop', 'crychic.json'],
    };
    for (const [id, [path, ...files]] of Object.entries(sources)) {
      const commands = Object.values(byId[id].commands).join('\n');
      const root = updates + path + '/' + channel;
      assert.deepEqual(commands.match(/https:[^\s'";]+/g), files.length ? files.map((name) => root + '/' + name) : [root], id);
    }
    const nix = byId.nixos.commands;
    assert.equal(nix.run, 'nix run github:crychic-dev/crychic/' + channel);
    assert.equal(nix.flakeInput, 'inputs.crychic.url = "github:crychic-dev/crychic/' + channel + '";');
    assert.equal(byId['nix-darwin'].commands.flakeInput, nix.flakeInput);
    assert.ok(nix.fetchGit.includes('ref = "' + channel + '";'));
    assert.equal(nix.addPin, 'npins add github crychic-dev crychic --branch ' + channel);
    assert.ok(nix.cache.includes('https://crychic.cachix.org'));
    const cask = 'crychic-dev/tap/crychic' + (channel === 'stable' ? '' : '@' + channel);
    assert.equal(byId.homebrew.commands.install, 'brew install --cask ' + cask);
    assert.ok(byId['nix-darwin'].commands.homebrew.includes('"' + cask + '"'));
    assert.equal(byId.arch.commands.aur, 'paru -S crychic-git');
  });
}

test('only known channels can appear in commands and links', () => {
  for (const invalid of ['../canary', 'stable; echo', 'Stable', 'nightly', '', null]) {
    assert.throws(() => installCatalog(invalid), RangeError);
  }
  for (const channel of channels) {
    for (const method of Object.values(installCatalog(channel)).flat()) {
      for (const url of JSON.stringify(method).match(/https?:[^\s"'\\]+/g) ?? []) {
        assert.ok(url.startsWith(updates) || url.startsWith(redirect) || url === repo ||
          url === 'https://github.com/crychic-dev/gentoo-overlay.git' || url === 'https://crychic.cachix.org', url);
      }
    }
  }
});

test('Linux instructions use the validated filename, including promoted and compressed packages', () => {
  const files = [...parseDesktop('stable', fixture('stable.json')), ...parseDesktop('canary', fixture('canary.json'))]
    .filter((file) => file.platform === 'linux');
  assert.deepEqual(files.map((file) => linuxInstallCommand(file)), [
    'chmod +x crychic-0.1.1-linux-x86_64.AppImage\n./crychic-0.1.1-linux-x86_64.AppImage',
    'sudo apt install ./crychic-0.1.1-linux-x86_64.deb',
    'sudo pacman -U crychic-0.1.1-linux-x86_64.pkg.tar.gz',
    'chmod +x crychic-canary-20261229.060701-771f902-linux-aarch64.AppImage\n./crychic-canary-20261229.060701-771f902-linux-aarch64.AppImage',
    'sudo apt install ./crychic-canary-20261229.060701-771f902-linux-aarch64.deb',
    'sudo pacman -U crychic-canary-20261229.060701-771f902-linux-aarch64.pkg.tar.zst',
  ]);
  assert.equal(linuxInstallCommand({ ...files[1], url: updates + 'pkg/v0.1.0/original+arm64.deb' }),
    'sudo apt install ./original+arm64.deb');
});

test('standalone commands preserve exact published names and use the selected RPM manager', () => {
  const tar = 'crychic-canary-20261229.060701-771f902-linux-aarch64';
  const rpm = { kind: 'rpm', url: updates + 'rpm/stable/packages/signed-0123.rpm' };
  assert.equal(linuxInstallCommand(rpm, 'rpm-dnf'), 'sudo dnf install ./signed-0123.rpm');
  assert.equal(linuxInstallCommand(rpm, 'rpm-zypper'), 'sudo zypper install ./signed-0123.rpm');
  assert.equal(linuxInstallCommand({ kind: 'tarball', url: updates + 'canary/c1/' + tar + '.tar.gz' }),
    'tar -xzf ' + tar + '.tar.gz\n./' + tar + '/bin/crychic');
  assert.equal(linuxInstallCommand({ kind: 'txz', url: updates + 'slackware/canary/pkg.txz' }),
    'sudo upgradepkg --install-new pkg.txz');
  assert.equal(linuxInstallCommand({ kind: 'xbps', url: updates + 'xbps/beta/pkg.xbps' }),
    'xbps-rindex -a pkg.xbps\nsudo xbps-install -R "$PWD" crychic');
  const gentoo = linuxInstallCommand({ kind: 'ebuild', url: updates + 'pkg/v1/crychic-bin-1.ebuild' });
  assert.equal(gentoo.split('crychic-bin-1.ebuild').length, 3);
});

test('foreign, ambiguous, shell-active and wrong-format filenames never become commands', () => {
  const prefix = repo + '/releases/download/v1/';
  for (const url of [
    'http://updates.crychic.moe/pkg/v1/file.deb', 'https://evil.test/pkg/v1/file.deb',
    'https://github.com/other/project/releases/download/v1/file.deb', updates + 'fdroid/stable/repo/file.deb',
    ...['../file.deb', '%2f.deb', '-file.deb', 'bad;id.deb', 'bad\nfile.deb', 'file$(id).deb', 'bad file.deb',
      'file?x.deb', 'file.AppImage', 'file.pkg.tar.zst'].map((name) => prefix + name),
  ]) assert.equal(linuxInstallCommand({ kind: 'deb', url }), null, url);
});

// Standalone site checkouts can point this test at a local Crychic checkout.
const guides = process.env.CRYCHIC_INSTALL_DOCS ?? fileURLToPath(new URL('../../../../docs/install/', import.meta.url));
const checkDocs = process.env.CRYCHIC_INSTALL_DOCS || existsSync(guides);
for (const suffix of ['', '.zh-Hans', '.zh-Hant', '.ja']) {
  test('catalog matches the 13 installation guides: ' + (suffix.slice(1) || 'en'), {
    skip: checkDocs ? false : 'Set CRYCHIC_INSTALL_DOCS to the docs/install directory',
  }, () => {
    const guide = (topic) => readFileSync(join(guides, topic + suffix + '.md'), 'utf8').replaceAll('\r\n', '\n');
    const nix = guide('nixos');
    for (const method of Object.values(installCatalog('stable')).flat()) {
      const doc = guide(method.topic);
      if (method.configFile) assert.ok(doc.includes(method.configFile), method.id);
      for (const [step, command] of Object.entries(method.commands ?? {})) {
        assert.ok((step === 'flakeInput' ? nix : doc).includes(command), method.id + '.' + step);
      }
    }
    for (const channel of channels) {
      const catalog = installCatalog(channel);
      for (const method of Object.values(catalog).flat()) {
        if (!method.source) continue;
        const doc = guide(method.topic);
        for (const value of Object.values(method.source)) assert.ok(doc.includes(value), value);
      }
      const cask = catalog.macos.find((method) => method.id === 'homebrew').commands.install.split(' ').at(-1);
      assert.ok(guide('macos').includes(cask), cask);
    }
    for (const [topic, kind, extension] of [
      ['linux', 'appimage', '.AppImage'], ['debian', 'deb', '.deb'], ['arch', 'pacman', '.pkg.tar.gz'], ['linux', 'tarball', '.tar.gz'],
    ]) {
      const url = repo + '/releases/download/v1/crychic-1.2.3-linux-x86_64' + extension;
      const template = linuxInstallCommand({ kind, url }).replaceAll('1.2.3', '<ver>').replaceAll('x86_64', '<arch>');
      assert.ok(guide(topic).includes(template), template);
    }
  });
}

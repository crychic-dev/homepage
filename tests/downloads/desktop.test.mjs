import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseDesktop } from '../../src/lib/downloads/feeds.ts';
import { fixture } from './fixtures.mjs';

const stable = fixture('stable.json');
const canary = fixture('canary.json');
const github = 'https://github.com/crychic-dev/crychic/releases/download/';
const updates = 'https://updates.crychic.moe/';

const manifest = JSON.parse(stable);
function withFile(changes, channel = 'stable') {
  return JSON.stringify({ ...manifest, channel, files: [{ ...manifest.files[0], ...changes }] });
}

test('desktop target, kind, version, build, size and hash survive normalization', () => {
  const downloads = parseDesktop('stable', stable);
  assert.deepEqual(downloads[0], {
    platform: 'linux', arch: 'x64', kind: 'appimage', version: '0.1.1', build: '2026.1227.92220',
    size: 130083320, sha256: '907eb9621dc8cb4f9a3a8f67eb56d0edd3a107487c222bc08b3c7bab92e55dec',
    url: github + 'v0.1.1/crychic-0.1.1-linux-x86_64.AppImage',
  });
  const matrix = [...downloads, ...parseDesktop('canary', canary)];
  assert.deepEqual(matrix.map(({ platform, arch, kind }) => [platform, arch, kind]), [
    ['linux', 'x64', 'appimage'], ['linux', 'x64', 'deb'], ['linux', 'x64', 'pacman'],
    ['macos', 'arm64', 'dmg'], ['windows', 'arm64', 'setup'],
    ['linux', 'arm64', 'appimage'], ['linux', 'arm64', 'deb'], ['linux', 'arm64', 'pacman'],
    ['windows', 'x64', 'setup'],
  ]);
  assert.equal(matrix[2].url, github + 'v0.1.1/crychic-0.1.1-linux-x86_64.pkg.tar.gz');
  assert.equal(matrix[7].url, updates + 'canary/canary-20261229.060701-771f902/crychic-canary-20261229.060701-771f902-linux-aarch64.pkg.tar.zst');
});

test('promotions retain the original GitHub package even on a different channel', () => {
  for (const channel of ['beta', 'canary']) {
    const promoted = JSON.stringify({ ...manifest, channel });
    assert.deepEqual(parseDesktop(channel, promoted), parseDesktop('stable', stable));
  }
});

test('a snapshot cannot contain competing downloads for one target and kind', () => {
  const duplicate = { ...manifest.files[0], url: updates + 'pkg/v1/other.AppImage' };
  assert.deepEqual(parseDesktop('stable', JSON.stringify({ ...manifest, files: [...manifest.files, duplicate] })), []);
});

test('skip unknown targets, mismatched kinds and invalid files', () => {
  for (const invalid of [
    { target: 'linux_any' }, { target: 'macos_x64', kind: 'dmg', url: github + 'v1/mac.dmg' },
    { target: 'linux_arm64', kind: 'txz', url: updates + 'slackware/stable/wrong.txz' },
    { size: 0 }, { size: -2 }, { size: '1' }, { size: 1.5 }, { sha256: 'a' }, { sha256: undefined },
    { kind: 'zip' }, { kind: 'deb' }, { kind: 'toString' }, { kind: undefined }, { url: null },
  ]) assert.deepEqual(parseDesktop('stable', withFile(invalid)), []);
});

test('reject malformed or foreign desktop metadata', () => {
  for (const changes of [
    { format: 2 }, { format: '1' }, { files: {} }, { version: null }, { channel: 'beta' },
    ...['', '0', '2026..1', '2e2', '-10', '2026.1.1e2', '9007199254740993'].map((build) => ({ build })),
  ]) assert.deepEqual(parseDesktop('stable', JSON.stringify({ ...manifest, ...changes })), []);
});

test('reject untrusted or ambiguous raw paths before URL normalization', () => {
  const file = 'v0.1.1/crychic.AppImage';
  for (const url of [
    'http://github.com/crychic-dev/crychic/releases/download/' + file,
    'https://github.com.evil.test/crychic-dev/crychic/releases/download/' + file,
    'https://github.com@evil.test/crychic-dev/crychic/releases/download/' + file,
    'https://evil.test@github.com/crychic-dev/crychic/releases/download/' + file,
    'https://github.com/crychic-dev/other/releases/download/' + file,
    'https://github.com/crychic-dev/crychic/releases/downloads/' + file,
    'https://updates.crychic.moe.evil.test/pkg/' + file, updates + 'releases/' + file,
    updates + 'altstore/stable/' + file, 'javascript:alert(1)', 'file:///tmp/client.AppImage',
    github + '../' + file, github + 'v/../' + file, github + '%2E%2E/client.AppImage',
    github + 'v/..%252fclient.AppImage', github + 'v/..\\client.AppImage', github + 'v//client.AppImage',
    github + 'v/client?as=.AppImage', github + 'v/file#x.AppImage', github + 'v/evil\n.AppImage',
  ]) assert.deepEqual(parseDesktop('stable', withFile({ url })), [], url);
});

test('native repositories only supply their own channel, path and package type', () => {
  for (const [source, path, kind] of [
    ['rpm', 'rpm/beta/packages/', 'rpm'], ['xbps', 'xbps/beta/', 'xbps'], ['slackware', 'slackware/beta/', 'txz'],
  ]) {
    const url = updates + path + 'crychic-1.0.' + kind;
    const body = withFile({ kind, url }, 'beta');
    assert.equal(parseDesktop('beta', body, source)[0].url, url);
    assert.deepEqual(parseDesktop('beta', body), []);
    for (const invalid of [url.replace('/beta/', '/stable/'), url.replace('crychic-1', '../crychic'), url + ';true.' + kind]) {
      assert.deepEqual(parseDesktop('beta', withFile({ kind, url: invalid }, 'beta'), source), []);
    }
  }
});

test('tarball, pacman and architecture-independent ebuild stay distinct', () => {
  const url = github + 'v1/crychic-1-linux-x86_64.tar.gz';
  assert.equal(parseDesktop('stable', withFile({ kind: 'tarball', url }))[0].arch, 'x64');
  assert.deepEqual(parseDesktop('stable', withFile({ kind: 'tarball', url: url.replace('.tar', '.pkg.tar') })), []);
  const ebuild = { kind: 'ebuild', target: 'linux_any', url: github + 'v1/crychic-bin-1.ebuild' };
  assert.equal(parseDesktop('stable', withFile(ebuild))[0].arch, 'any');
  assert.deepEqual(parseDesktop('beta', withFile(ebuild, 'beta')), []);
});

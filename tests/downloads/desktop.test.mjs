import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parse, stringify } from 'yaml';
import { parseDesktop } from '../../src/lib/downloads/server/feeds.ts';
import { fixture } from './fixtures.mjs';

const stable = fixture('release.yaml');
const canary = fixture('canary.yaml');
const github = 'https://github.com/crychic-dev/crychic/releases/download/';
const updates = 'https://updates.crychic.moe/';

function withFile(changes) {
  const feed = parse(stable);
  const release = feed.releases[0];
  release.targets = { linux_x64: [{ ...release.targets.linux_x64[0], ...changes }] };
  return stringify(feed);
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
    const feed = parse(stable);
    feed.releases[0].channel = channel;
    assert.deepEqual(parseDesktop(channel, stringify(feed)), parseDesktop('stable', stable));
  }
});

test('select the newest build per target and kind independent of feed order or version label', () => {
  const feed = parse(stable);
  const original = feed.releases[0];
  const deb = original.targets.linux_x64[1];
  const newer = updates + 'pkg/v0.1.0/custom-x64.deb';
  feed.releases.push({
    version: '0.1.0', build: '2026.1227.100000',
    targets: { linux_x64: [{ ...deb, url: newer }] },
  }, {
    version: '0.2.0', build: '2026.929.230000',
    targets: { linux_x64: [{ ...deb, url: github + 'v0.2.0/older.deb' }] },
  });
  for (const order of [feed.releases, [...feed.releases].reverse()]) {
    const downloads = parseDesktop('stable', stringify({ ...feed, releases: order }));
    assert.equal(downloads.length, 5);
    assert.equal(downloads.find((file) => file.kind === 'deb').url, newer);
    assert.ok(downloads.filter((file) => file.kind !== 'deb').every((file) => file.build === original.build));
  }
});

test('normalize Windows exe, skip unknown targets, mismatched kinds and invalid files', () => {
  const feed = parse(stable);
  const targets = feed.releases[0].targets;
  targets.windows_arm64[0].kind = 'exe';
  targets.macos_x64 = structuredClone(targets.macos_arm64);
  targets.linux_x64 = [null, { ...targets.windows_arm64[0] }, { ...targets.linux_x64[1], kind: 'rpm' }];
  assert.deepEqual(parseDesktop('stable', stringify(feed)).map((file) => file.kind), ['dmg', 'setup']);
  for (const invalid of [
    { size: 0 }, { size: -2 }, { size: '1' }, { size: 1.5 }, { sha256: 'a' }, { sha256: undefined },
    { kind: 'zip' }, { kind: 'deb' }, { kind: 'toString' }, { kind: undefined }, { url: null },
  ]) assert.deepEqual(parseDesktop('stable', withFile(invalid)), []);
});

test('reject malformed or foreign desktop metadata', () => {
  for (const body of [
    '', '[]', 'format: 1\nname: [', 'format: 1\n' + stable, stable.replace('format: 1', 'format: 2'),
    stable.replace('format: 1', 'format: "1"'), stable.replace('Crychic', 'Other'),
    stable.replace('releases:', 'other:'), stable.replace('"0.1.1"', 'null'),
    ...['', '0', '2026..1', '2e2', '-10', '2026.1.1e2', '9007199254740993'].map((build) => stable.replace('2026.1227.92220', build)),
    canary,
  ]) assert.deepEqual(parseDesktop('stable', body), []);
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

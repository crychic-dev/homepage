import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseAndroid, parseIOS } from '../../src/lib/downloads/server/feeds.ts';
import { fixture } from './fixtures.mjs';

const appID = 'moe.crychic.app';
const updates = 'https://updates.crychic.moe/';
const fdroid = JSON.parse(fixture('index-v2.json'));
const altstore = JSON.parse(fixture('altstore.json'));
const [olderAPK, newerAPK] = Object.values(fdroid.packages[appID].versions);
const [newerIPA, olderIPA] = altstore.apps[0].versions;

function android(...entries) {
  const versions = Object.fromEntries(entries.map((entry) => [entry.file.sha256, entry]));
  return parseAndroid('canary', JSON.stringify({ packages: { [appID]: { versions } } }));
}

function ios(...versions) {
  const apps = [{ bundleIdentifier: 'other', versions: [newerIPA] }, { bundleIdentifier: appID, versions }];
  return parseIOS('canary', JSON.stringify({ apps }));
}

test('select the newest ARM64 APK and resolve file.name against the trusted channel repo', () => {
  const result = parseAndroid('canary', fixture('index-v2.json'));
  assert.deepEqual(result, [{
    platform: 'android', arch: 'arm64', kind: 'apk', build: '31298821', version: 'canary-20261229.060701-771f902',
    size: 47364076, minSdkVersion: 29, sha256: newerAPK.file.sha256,
    url: updates + 'fdroid/canary/repo/crychic-canary-20261229.060701-771f902-android-aarch64.apk',
  }]);
  assert.deepEqual(android(newerAPK, olderAPK), result);
  const otherRepo = fixture('index-v2.json').replace(fdroid.repo.address, 'https://other.test');
  assert.deepEqual(parseAndroid('canary', otherRepo), result);
  const incompatible = { ...newerAPK.manifest, nativecode: ['x86_64', 'armeabi-v7a'] };
  assert.deepEqual(android({ ...newerAPK, manifest: incompatible }, olderAPK), android(olderAPK));
});

test('Android rejects other apps, invalid file metadata and incompatible manifests', () => {
  assert.deepEqual(parseAndroid('canary', fixture('index-v2.json').replace(appID, 'other')), []);
  for (const changes of [
    { nativecode: undefined }, { nativecode: 'arm64-v8a' }, { versionName: '' }, { usesSdk: {} },
    { versionCode: -1 }, { versionCode: 2.5 }, { versionCode: 2100000001 }, { versionCode: '31298821' },
  ]) assert.deepEqual(android({ ...newerAPK, manifest: { ...newerAPK.manifest, ...changes } }), []);
  for (const name of [
    '/../../file.apk', '%2e%2e%2ffile.apk', '//evil.test/file.apk', 'https://evil.test/file.apk',
    '/x\\evil.apk', '/nested/file.apk', '/file.exe', '/file.apk?x=.apk', '/file#x.apk', null,
  ]) assert.deepEqual(android({ ...newerAPK, file: { ...newerAPK.file, name } }), [], String(name));
  assert.deepEqual(android({ ...newerAPK, file: { ...newerAPK.file, size: 0 } }), []);
});

test('AltStore uses the matching bundle and numeric buildVersion, independent of order', () => {
  const result = ios(olderIPA, newerIPA);
  assert.deepEqual(result, [{
    platform: 'ios', arch: 'arm64', kind: 'ipa', build: '31298821', version: '2026.1229.60701',
    minOSVersion: '15.0', size: 51502548,
    url: updates + 'altstore/canary/crychic-canary-20261229.060701-771f902-ios-aarch64.ipa',
  }]);
  assert.deepEqual(parseIOS('canary', fixture('altstore.json')), result);
  assert.equal(ios({ ...olderIPA, buildVersion: '100' }, { ...newerIPA, buildVersion: '99' })[0].version, olderIPA.version);
  assert.equal(ios({ ...olderIPA, buildVersion: '2.10' }, { ...newerIPA, buildVersion: '2.9' })[0].build, '2.10');
});

test('AltStore rejects wrong bundles, channel paths, foreign origins and missing fields', () => {
  assert.deepEqual(parseIOS('canary', fixture('altstore.json').replace(appID, 'other')), []);
  assert.deepEqual(parseIOS('stable', fixture('altstore.json')), []);
  for (const downloadURL of [
    'http://updates.crychic.moe/altstore/canary/x.ipa', 'https://evil.test/x.ipa', updates + 'altstore/canary/../x.ipa',
    updates + 'altstore/canary/%2e%2e%2fx.ipa', updates + 'altstore/canary/x.apk', updates + 'other/file.ipa', null,
  ]) assert.deepEqual(ios({ ...newerIPA, downloadURL }), [], String(downloadURL));
  for (const changes of [
    { version: '' }, { buildVersion: '0' }, { buildVersion: '1e3' }, { minOSVersion: null },
    { minOSVersion: 'seventeen' }, { size: -1 }, { downloadURL: undefined },
  ]) assert.deepEqual(ios({ ...newerIPA, ...changes }), []);
});

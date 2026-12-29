import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveReleases } from '../../src/lib/downloads/server/resolve.ts';
import { feedUrls } from '../../src/lib/downloads/server/urls.ts';
import { fixture } from './fixtures.mjs';

const canary = {
  desktop: { status: 200, body: fixture('canary.yaml') },
  android: { status: 200, body: fixture('index-v2.json') },
  ios: { status: 200, body: fixture('altstore.json') },
};

test('channel endpoints follow the desktop, F-Droid and AltStore publishers', () => {
  const base = 'https://updates.crychic.moe/';
  for (const channel of ['stable', 'beta', 'canary']) {
    assert.deepEqual(feedUrls(channel), {
      desktop: base + (channel === 'stable' ? 'release' : channel) + '.yaml',
      android: base + 'fdroid/' + channel + '/repo/index-v2.json',
      ios: base + 'altstore/' + channel + '.json',
    });
  }
  assert.throws(() => feedUrls('../other'), RangeError);
});

test('a normalized channel payload exposes only selected files and survives a JSON round trip', () => {
  const payload = resolveReleases('canary', canary);
  assert.equal(payload.channel, 'canary');
  assert.deepEqual(JSON.parse(JSON.stringify(payload)), payload);
  for (const [source, count] of Object.entries({ desktop: 4, android: 1, ios: 1 })) {
    assert.equal(payload[source].status, 'available');
    assert.equal(payload[source].downloads.length, count);
  }
  assert.doesNotMatch(JSON.stringify(payload), /notes|published|bundleIdentifier|manifest|nativecode/);
});

test('unpublished mobile channels leave desktop downloads available', () => {
  const missing = { status: 404, body: 'not found' };
  for (const channel of ['stable', 'beta']) {
    const body = fixture(channel === 'stable' ? 'release.yaml' : 'beta.yaml');
    const payload = resolveReleases(channel, { desktop: { status: 200, body }, android: missing, ios: missing });
    assert.equal(payload.desktop.status, 'available');
    assert.equal(payload.desktop.downloads[0].version, channel === 'stable' ? '0.1.1' : '0.1.0-beta.3');
    assert.deepEqual(payload.android, { status: 'unavailable' });
    assert.deepEqual(payload.ios, { status: 'unavailable' });
  }
});

test('404, network failures, 5xx and malformed data only affect their own source', () => {
  const healthy = resolveReleases('canary', canary);
  for (const source of Object.keys(canary)) {
    for (const response of [null, { status: 404 }, { status: 503 }, { status: 200 },
      { status: 200, body: 'not: [valid' }, { status: 200, body: '{}' },
    ]) {
      const payload = resolveReleases('canary', { ...canary, [source]: response });
      const status = response?.status === 404 ? 'unavailable' : 'error';
      assert.deepEqual(payload, { ...healthy, [source]: { status } });
    }
  }
});

test('YAML aliases cannot expand into the desktop feed', () => {
  const body = canary.desktop.body + 'extra: &ref [1, 2]\nagain: *ref\n';
  const payload = resolveReleases('canary', { ...canary, desktop: { status: 200, body } });
  assert.deepEqual(payload.desktop, { status: 'error' });
  assert.equal(payload.android.status, 'available');
});

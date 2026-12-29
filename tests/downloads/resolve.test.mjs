import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fetchReleases, resolveReleases } from '../../src/lib/downloads/resolve.ts';
import { feedUrls } from '../../src/lib/downloads/urls.ts';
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

test('a desktop 404 leaves both mobile sources available', () => {
  const result = resolveReleases('canary', { ...canary, desktop: { status: 404 } });
  assert.deepEqual(result.desktop, { status: 'unavailable' });
  assert.equal(result.android.status, 'available');
  assert.equal(result.ios.status, 'available');
});

test('direct requests run together, forbid redirects and distinguish HTTP errors from unpublished feeds', async (t) => {
  const urls = feedUrls('canary');
  const requests = new Map();
  t.mock.method(globalThis, 'fetch', (url, init) => {
    const { promise, resolve, reject } = Promise.withResolvers();
    requests.set(url, { resolve, reject, init });
    return promise;
  });
  const { promise: first, resolve: firstSource } = Promise.withResolvers();
  const pending = fetchReleases('canary', new AbortController().signal, firstSource);
  assert.deepEqual([...requests.keys()].sort(), Object.values(urls).sort());
  for (const { init } of requests.values()) assert.equal(init.redirect, 'error');
  requests.get(urls.desktop).resolve(new Response('', { status: 404 }));
  assert.deepEqual(await first, { desktop: { status: 'unavailable' } });
  requests.get(urls.android).reject(new TypeError('Failed to fetch'));
  requests.get(urls.ios).resolve(new Response(canary.ios.body));
  const result = await pending;
  assert.deepEqual(result.desktop, { status: 'unavailable' });
  assert.deepEqual(result.android, { status: 'error' });
  assert.equal(result.ios.status, 'available');
});

test('timeouts are source-local and switching channel cancels every remaining request', { timeout: 2000 }, async (t) => {
  const deadlines = [];
  t.mock.method(AbortSignal, 'timeout', (ms) => {
    assert.ok(ms > 0 && ms <= 8000);
    const deadline = new AbortController();
    deadlines.push(deadline);
    return deadline.signal;
  });
  t.mock.method(globalThis, 'fetch', (url, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason));
    if (url.endsWith('.yaml')) resolve(new Response(canary.desktop.body));
    if (url.endsWith('canary.json')) resolve(new Response(canary.ios.body));
  }));
  const pending = fetchReleases('canary', new AbortController().signal);
  assert.equal(deadlines.length, 3);
  deadlines[1].abort();
  const partial = await pending;
  assert.equal(partial.desktop.status, 'available');
  assert.equal(partial.android.status, 'error');
  assert.equal(partial.ios.status, 'available');

  const controller = new AbortController();
  const switched = fetchReleases('stable', controller.signal);
  controller.abort();
  const result = await switched;
  assert.equal(result.android.status, 'error');
  assert.equal(result.ios.status, 'error');
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { onRequest } from '../../functions/api/releases/[channel].ts';
import { feedUrls } from '../../src/lib/downloads/server/urls.ts';
import { fixture } from './fixtures.mjs';

const minute = 60_000;
const day = 24 * 60 * minute;
const origin = 'https://crychic.moe/api/releases/';
const canary = feedUrls('canary');
const stable = feedUrls('stable');

function setup(t) {
  let now = Date.UTC(2026, 11, 29);
  t.mock.method(Date, 'now', () => now);
  const entries = new Map();
  const cache = {
    async match(request) {
      assert.equal(request.method, 'GET');
      return entries.get(request.url)?.clone();
    },
    async put(request, response) {
      assert.equal(request.method, 'GET');
      entries.set(request.url, response);
    },
  };
  const original = globalThis.caches;
  globalThis.caches = { open: async () => cache };
  t.after(() => {
    if (original) globalThis.caches = original;
    else delete globalThis.caches;
  });
  const sources = new Map([
    [canary.desktop, fixture('canary.yaml')], [canary.android, fixture('index-v2.json')],
    [canary.ios, fixture('altstore.json')], [stable.desktop, fixture('release.yaml')],
    [stable.android, 404], [stable.ios, 404],
  ]);
  const upstream = t.mock.method(globalThis, 'fetch', async (url) => {
    const body = sources.get(url);
    if (body === undefined) throw new TypeError('offline');
    return typeof body === 'number' ? new Response(null, { status: body }) : new Response(body);
  });
  async function request(channel = 'stable', method = 'GET', query = '') {
    const pending = [];
    const response = await onRequest({
      request: new Request(origin + channel + query, { method }), params: { channel },
      waitUntil(task) { pending.push(task); },
    });
    await Promise.all(pending);
    return response;
  }
  return { request, sources, upstream, entries, advance(ms) { now += ms; } };
}

test('GET returns a compact payload, with mobile 404s and a separate 24-hour cache lifetime', async (t) => {
  const { request, entries } = setup(t);
  const response = await request();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'public, max-age=300');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('cross-origin-resource-policy'), 'same-origin');
  assert.match(response.headers.get('content-type'), /^application\/json/);
  assert.equal(response.headers.has('x-saved-at'), false);
  const body = await response.text();
  const payload = JSON.parse(body);
  assert.equal(body, JSON.stringify(payload));
  assert.equal(payload.channel, 'stable');
  assert.equal(payload.desktop.downloads.length, 5);
  assert.deepEqual(payload.android, { status: 'unavailable' });
  assert.deepEqual(payload.ios, { status: 'unavailable' });
  const snapshot = entries.get(origin + 'stable');
  assert.equal(snapshot.headers.get('cache-control'), 'public, max-age=86400');
  assert.equal(await snapshot.text(), body);
});

test('all three upstream requests start independently with a 3s timeout each', async (t) => {
  const { request, upstream } = setup(t);
  const timeout = t.mock.method(AbortSignal, 'timeout');
  const started = [];
  const gate = Promise.withResolvers();
  upstream.mock.mockImplementation(async (url, options) => {
    started.push([url, options]);
    return gate.promise;
  });
  const pending = request();
  await new Promise((resolve) => setImmediate(resolve));
  gate.reject(new Error('timeout'));
  assert.equal((await pending).status, 503);
  assert.deepEqual(started.map(([url]) => url), Object.values(stable));
  assert.deepEqual(timeout.mock.calls.map(({ arguments: args }) => args[0]), [3000, 3000, 3000]);
  assert.equal(new Set(started.map(([, options]) => options.signal)).size, 3);
});

test('Pages rejects upstream redirects without following them or accepting their bodies', async (t) => {
  const { request, upstream, entries } = setup(t);
  upstream.mock.mockImplementation(async () => new Response(fixture('release.yaml'), {
    status: 302, headers: { Location: 'https://example.com/release.yaml' },
  }));
  const response = await request();
  assert.equal(response.status, 503);
  assert.equal(entries.size, 0);
  const requests = upstream.mock.calls.map((call) => call.arguments);
  assert.deepEqual(requests.map(([url]) => url), Object.values(stable));
  assert.ok(requests.every(([, options]) => options.redirect === 'manual'));
});

test('HEAD warms the same GET cache, query parameters do not split it, channels stay isolated', async (t) => {
  const { request, advance, upstream } = setup(t);
  const head = await request('canary', 'HEAD', '?unused=1');
  assert.equal(head.status, 200);
  assert.equal(head.body, null);
  advance(5 * minute - 1);
  const hit = await request('canary');
  assert.equal(hit.headers.get('age'), '299');
  assert.equal((await hit.json()).ios.downloads[0].kind, 'ipa');
  assert.equal(upstream.mock.callCount(), 3);
  assert.equal((await (await request()).json()).channel, 'stable');
  advance(1);
  assert.equal((await request('canary')).headers.get('age'), '0');
  assert.equal(upstream.mock.callCount(), 9);
});

test('a failed refresh serves the last good payload through 24h without extending its lifetime', async (t) => {
  const { request, advance, sources } = setup(t);
  const body = await (await request()).text();
  sources.set(stable.desktop, 502);
  advance(5 * minute);
  assert.equal(await (await request()).text(), body);
  sources.clear();
  advance(day - 5 * minute);
  const stale = await request();
  assert.equal(stale.status, 200);
  assert.equal(stale.headers.get('cache-control'), 'no-store');
  assert.equal(await stale.text(), body);
  advance(1);
  const expired = await request();
  assert.equal(expired.status, 503);
  assert.equal(expired.headers.get('cache-control'), 'no-store');
});

test('bad or missing upstream data with no cache yields an uncacheable 503', async (t) => {
  const { request, sources, entries } = setup(t);
  sources.set(stable.desktop, 'format: 1');
  const response = await request();
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  sources.clear();
  const head = await request('beta', 'HEAD');
  assert.equal(head.status, 503);
  assert.equal(head.body, null);
  assert.equal(entries.size, 0);
});

test('partial errors keep healthy sources usable and preserve the last good snapshot', async (t) => {
  const { request, advance, sources } = setup(t);
  const good = await (await request('canary')).json();
  advance(6 * minute);
  sources.set(canary.android, 500);
  const response = await request('canary');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), { ...good, android: { status: 'error' } });
  sources.clear();
  assert.deepEqual(await (await request('canary')).json(), good);
});

test('ignore cached responses from another channel or with no downloads', async (t) => {
  const { request, sources, entries } = setup(t);
  await request('canary');
  sources.clear();
  const other = entries.get(origin + 'canary');
  entries.set(origin + 'stable', other);
  assert.equal((await request()).status, 503);
  const missing = { status: 'unavailable' };
  entries.set(origin + 'stable', Response.json({
    channel: 'stable', desktop: missing, android: missing, ios: missing,
  }, { headers: other.headers }));
  assert.equal((await request()).status, 503);
});

test('reject unknown channels and unsupported methods before upstream I/O', async (t) => {
  const { request, upstream } = setup(t);
  assert.equal((await request('nightly')).status, 404);
  const head = await request('unknown', 'HEAD');
  assert.equal(head.status, 404);
  assert.equal(head.body, null);
  for (const method of ['POST', 'PUT', 'DELETE', 'OPTIONS']) {
    const response = await request('stable', method);
    assert.equal(response.status, 405);
    assert.equal(response.headers.get('allow'), 'GET, HEAD');
    assert.equal(response.headers.get('cache-control'), 'no-store');
  }
  assert.equal(upstream.mock.callCount(), 0);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fetchDownloads } from '../../src/lib/downloads/resolve.ts';
import { feedUrls } from '../../src/lib/downloads/urls.ts';
import { fixture } from './fixtures.mjs';

const base = 'https://updates.crychic.moe/';
const signal = new AbortController().signal;

test('channel endpoints follow each independent publisher', () => {
  for (const channel of ['stable', 'beta', 'canary']) {
    assert.deepEqual(feedUrls(channel), {
      desktop: base + 'downloads/' + channel + '.json',
      rpm: base + 'rpm/' + channel + '/downloads.json',
      xbps: base + 'xbps/' + channel + '/downloads.json',
      slackware: base + 'slackware/' + channel + '/downloads.json',
      android: base + 'fdroid/' + channel + '/repo/index-v2.json',
      ios: base + 'altstore/' + channel + '.json',
    });
  }
  assert.throws(() => feedUrls('../other'), RangeError);
});

test('only fetch the selected source and forbid redirects', async (t) => {
  const urls = feedUrls('canary');
  const responses = { desktop: 'canary.json', android: 'index-v2.json', ios: 'altstore.json' };
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    requests.push(url);
    assert.equal(init.redirect, 'error');
    const source = Object.keys(urls).find((name) => urls[name] === url);
    return new Response(fixture(responses[source]));
  });
  for (const source of Object.keys(responses)) {
    const result = await fetchDownloads('canary', source, signal);
    assert.deepEqual(requests.splice(0), [urls[source]]);
    assert.equal(result.status, 'available');
    assert.equal(result.downloads.length, source === 'desktop' ? 4 : 1);
    assert.doesNotMatch(JSON.stringify(result), /notes|published|bundleIdentifier|manifest|nativecode/);
  }
});

test('a partial Beta release offers only its published Windows installer', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response(fixture('beta.json')));
  const result = await fetchDownloads('beta', 'desktop', signal);
  assert.equal(result.status, 'available');
  assert.deepEqual(result.downloads.map(({ platform, kind, version }) => [platform, kind, version]), [
    ['windows', 'setup', '0.1.0-beta.3'],
  ]);
});

test('only a 404 means unpublished, not malformed data or a transport failure', async (t) => {
  let response;
  t.mock.method(globalThis, 'fetch', async () => {
    if (!response) throw new TypeError('offline');
    return response;
  });
  for (const source of Object.keys(feedUrls('stable'))) {
    for (response of [null, new Response('', { status: 503 }), new Response('{'), new Response('{}')]) {
      assert.deepEqual(await fetchDownloads('stable', source, signal), { status: 'error' });
    }
    response = new Response('', { status: 404 });
    assert.deepEqual(await fetchDownloads('stable', source, signal), { status: 'unavailable' });
  }
});

test('switches and deadlines cancel in-flight downloads', { timeout: 2000 }, async (t) => {
  const timeout = new AbortController();
  t.mock.method(AbortSignal, 'timeout', (ms) => {
    assert.ok(ms > 0 && ms <= 8000);
    return timeout.signal;
  });
  t.mock.method(globalThis, 'fetch', (url, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason));
  }));
  const controller = new AbortController();
  const switched = fetchDownloads('stable', 'rpm', controller.signal);
  controller.abort();
  assert.deepEqual(await switched, { status: 'error' });
  const pending = fetchDownloads('beta', 'xbps', signal);
  timeout.abort();
  assert.deepEqual(await pending, { status: 'error' });
});

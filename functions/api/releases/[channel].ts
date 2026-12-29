import { channels, type Channel, type ReleasePayload } from '../../../src/lib/downloads/types.ts';
import { resolveReleases } from '../../../src/lib/downloads/server/resolve.ts';
import { feedUrls } from '../../../src/lib/downloads/server/urls.ts';

const freshSeconds = 5 * 60;
const retentionSeconds = 24 * 60 * 60;
const sourceTimeoutMs = 3000;
const securityHeaders = {
  'Content-Type': 'application/json; charset=utf-8',
  'X-Content-Type-Options': 'nosniff',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
};

interface PagesContext {
  request: Request;
  params: { channel: string | string[] };
  waitUntil(task: Promise<unknown>): void;
}

async function readSource(url: string) {
  try {
    // Workers requires a compatibility flag for redirect: 'error'. Reject 3xx without following them.
    const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(sourceTimeoutMs) });
    if (response.status === 200) return { status: 200, body: await response.text() };
    await response.body?.cancel();
    return { status: response.status };
  } catch {
    return null;
  }
}

async function refresh(channel: Channel): Promise<ReleasePayload> {
  const urls = feedUrls(channel);
  const [desktop, android, ios] = await Promise.all([
    readSource(urls.desktop), readSource(urls.android), readSource(urls.ios),
  ]);
  return resolveReleases(channel, { desktop, android, ios });
}

function hasDownloads(payload: ReleasePayload) {
  return [payload.desktop, payload.android, payload.ios].some((feed) =>
    feed.status === 'available' && feed.downloads.length > 0
  );
}

async function readSnapshot(cache: Cache, key: Request, channel: Channel) {
  const cached = await cache.match(key);
  if (cached?.status !== 200) return;
  const savedAt = Number(cached.headers.get('X-Saved-At'));
  if (!Number.isFinite(savedAt) || savedAt > Date.now() || Date.now() - savedAt > retentionSeconds * 1000) return;
  const body = await cached.text();
  const payload: ReleasePayload = JSON.parse(body);
  if (payload.channel === channel && hasDownloads(payload)) return { body, savedAt };
}

function reply(request: Request, status: number, body: string, age?: number) {
  const headers = new Headers(securityHeaders);
  headers.set('Cache-Control', age === undefined ? 'no-store' : 'public, max-age=' + freshSeconds);
  if (age !== undefined) headers.set('Age', String(age));
  if (status === 405) headers.set('Allow', 'GET, HEAD');
  return new Response(request.method === 'HEAD' ? null : body, { status, headers });
}

export async function onRequest(context: PagesContext): Promise<Response> {
  const { request, params } = context;
  const channel = channels.find((name) => name === params.channel);
  if (!channel) return reply(request, 404, '{"error":"not_found"}');
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return reply(request, 405, '{"error":"method_not_allowed"}');
  }

  // The Cache API drops expired entries and ignores stale-if-error. Keep the
  // last good body privately for a day, with a separate public freshness window.
  const key = new Request(new URL('/api/releases/' + channel, request.url));
  let cache: Cache | undefined;
  let snapshot;
  try {
    cache = await globalThis.caches?.open('release-payloads-v1');
    if (cache) snapshot = await readSnapshot(cache, key, channel);
  } catch {
    console.warn('Release cache unavailable');
  }
  if (snapshot) {
    const age = Math.floor((Date.now() - snapshot.savedAt) / 1000);
    if (age < freshSeconds) return reply(request, 200, snapshot.body, age);
  }

  const payload = await refresh(channel);
  if (!hasDownloads(payload)) {
    if (snapshot && Date.now() - snapshot.savedAt <= retentionSeconds * 1000) {
      return reply(request, 200, snapshot.body);
    }
    return reply(request, 503, '{"error":"releases_unavailable"}');
  }

  const body = JSON.stringify(payload);
  // Let a retry recover a failed source without overwriting the last good snapshot.
  const feeds = [payload.desktop, payload.android, payload.ios];
  if (feeds.some((feed) => feed.status === 'error')) return reply(request, 200, body);
  if (cache) {
    const entry = new Response(body, { headers: {
      ...securityHeaders,
      'Cache-Control': 'public, max-age=' + retentionSeconds,
      'X-Saved-At': String(Date.now()),
    } });
    context.waitUntil(cache.put(key, entry).catch(() => console.warn('Release cache write failed')));
  }
  return reply(request, 200, body, 0);
}

import type { Channel, Download, FeedResult, ReleasePayload } from './types.ts';
import { feedUrls } from './urls.ts';
import { parseAndroid, parseDesktop, parseIOS } from './feeds.ts';

// A transport failure has no HTTP response. Only a real 404 means unpublished.
type Upstream = { status: number; body?: string } | null;

interface Feeds {
  desktop: Upstream;
  android: Upstream;
  ios: Upstream;
}

function resolve<T extends Download>(
  channel: Channel,
  response: Upstream,
  parse: (channel: Channel, body: string) => T[],
): FeedResult<T> {
  if (response?.status === 404) return { status: 'unavailable' };
  if (response?.status !== 200 || !response.body) return { status: 'error' };
  try {
    const downloads = parse(channel, response.body);
    return downloads.length ? { status: 'available', downloads } : { status: 'error' };
  } catch {
    return { status: 'error' };
  }
}

export function resolveReleases(channel: Channel, feeds: Feeds): ReleasePayload {
  return {
    channel,
    desktop: resolve(channel, feeds.desktop, parseDesktop),
    android: resolve(channel, feeds.android, parseAndroid),
    ios: resolve(channel, feeds.ios, parseIOS),
  };
}

async function fetchFeed(url: string, signal: AbortSignal): Promise<Upstream> {
  try {
    const response = await fetch(url, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
      redirect: 'error',
    });
    return { status: response.status, body: response.ok ? await response.text() : undefined };
  } catch {
    return null;
  }
}

export async function fetchReleases(
  channel: Channel,
  signal: AbortSignal,
  onSource?: (payload: Partial<ReleasePayload>) => void,
): Promise<ReleasePayload> {
  const urls = feedUrls(channel);
  async function read<T extends Download>(source: keyof Feeds, parse: (channel: Channel, body: string) => T[]) {
    const result = resolve(channel, await fetchFeed(urls[source], signal), parse);
    if (!signal.aborted) onSource?.({ [source]: result });
    return result;
  }
  const [desktop, android, ios] = await Promise.all([
    read('desktop', parseDesktop), read('android', parseAndroid), read('ios', parseIOS),
  ]);
  return { channel, desktop, android, ios };
}

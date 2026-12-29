import type { Channel, Download, FeedResult, ReleasePayload } from '../types.ts';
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

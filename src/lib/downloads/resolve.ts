import type { Channel, FeedResult, Source } from './types.ts';
import { feedUrls } from './urls.ts';
import { parseAndroid, parseDesktop, parseIOS } from './feeds.ts';

export async function fetchDownloads(channel: Channel, source: Source, signal: AbortSignal): Promise<FeedResult> {
  try {
    const response = await fetch(feedUrls(channel)[source], {
      signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
      redirect: 'error',
    });
    if (response.status === 404) return { status: 'unavailable' };
    if (response.status !== 200) return { status: 'error' };
    const body = await response.text();
    const downloads = source === 'android' ? parseAndroid(channel, body)
      : source === 'ios' ? parseIOS(channel, body) : parseDesktop(channel, body, source);
    return downloads.length ? { status: 'available', downloads } : { status: 'error' };
  } catch {
    return { status: 'error' };
  }
}

import { isReleaseURL, safeSegment, updates } from '../release-file.ts';
import { channels, type Channel } from '../types.ts';

export function fdroidRepo(channel: Channel) {
  return updates + '/fdroid/' + channel + '/repo';
}

export function feedUrls(channel: Channel) {
  if (!channels.includes(channel)) throw new RangeError('Unknown release channel');
  return {
    desktop: updates + '/' + (channel === 'stable' ? 'release' : channel) + '.yaml',
    android: fdroidRepo(channel) + '/index-v2.json',
    ios: updates + '/altstore/' + channel + '.json',
  };
}

export function apkURL(channel: Channel, name: unknown) {
  if (typeof name !== 'string' || !channels.includes(channel)) return null;
  const file = name.replace(/^\//, '');
  if (!safeSegment(file) || !file.endsWith('.apk')) return null;
  return fdroidRepo(channel) + '/' + file;
}

export function isIPAURL(channel: Channel, url: string) {
  if (!url.endsWith('.ipa') || !channels.includes(channel)) return false;
  const prefix = updates + '/altstore/' + channel + '/';
  return isReleaseURL(url) || (url.startsWith(prefix) && safeSegment(url.slice(prefix.length)));
}

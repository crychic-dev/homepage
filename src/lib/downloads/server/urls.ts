import { repository } from '../../../links.ts';
import { channels, type Channel } from '../types.ts';

const updates = 'https://updates.crychic.moe';

function fdroidRepo(channel: Channel) {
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

// Check the raw path before any URL parser can collapse dot segments or backslashes.
function safeSegment(value: string) {
  return /^[a-zA-Z0-9][a-zA-Z0-9._+-]*$/.test(value) && !value.includes('..');
}

const releasePrefixes = [repository + '/releases/download/', updates + '/pkg/', updates + '/canary/'];

export function isReleaseURL(url: string) {
  return releasePrefixes.some((prefix) => {
    if (!url.startsWith(prefix)) return false;
    const parts = url.slice(prefix.length).split('/');
    return parts.length === 2 && parts.every(safeSegment);
  });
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

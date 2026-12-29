import { fdroidRepo, updates } from '../release-file.ts';
import { channels, type Channel } from '../types.ts';

export function feedUrls(channel: Channel) {
  if (!channels.includes(channel)) throw new RangeError('Unknown release channel');
  return {
    desktop: updates + '/' + (channel === 'stable' ? 'release' : channel) + '.yaml',
    android: fdroidRepo(channel) + '/index-v2.json',
    ios: updates + '/altstore/' + channel + '.json',
  };
}

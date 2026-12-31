import { fdroidRepo, updates } from './release-file.ts';
import { channels, type Channel } from './types.ts';

export function feedUrls(channel: Channel) {
  if (!channels.includes(channel)) throw new RangeError('Unknown release channel');
  return {
    desktop: updates + '/downloads/' + channel + '.json',
    rpm: updates + '/rpm/' + channel + '/downloads.json',
    xbps: updates + '/xbps/' + channel + '/downloads.json',
    slackware: updates + '/slackware/' + channel + '/downloads.json',
    android: fdroidRepo(channel) + '/index-v2.json',
    ios: updates + '/altstore/' + channel + '.json',
  };
}

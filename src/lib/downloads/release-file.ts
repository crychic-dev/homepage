import { repository } from '../../links.ts';
import { channels, type Channel, type DesktopDownload, type Download } from './types.ts';

export const updates = 'https://updates.crychic.moe';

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

export function linuxPackageKind(url: string) {
  if (url.endsWith('.AppImage')) return 'appimage';
  if (url.endsWith('.deb')) return 'deb';
  if (url.endsWith('.pkg.tar.gz') || url.endsWith('.pkg.tar.zst')) return 'pacman';
  return null;
}

type LinuxPackage = Extract<DesktopDownload, { platform: 'linux' }>;

export function linuxInstallCommand({ kind, url }: Pick<LinuxPackage, 'kind' | 'url'>) {
  if (!isReleaseURL(url) || linuxPackageKind(url) !== kind) return null;
  const filename = url.slice(url.lastIndexOf('/') + 1);
  switch (kind) {
    case 'appimage': return 'chmod +x ' + filename + '\n./' + filename;
    case 'deb': return 'sudo apt install ./' + filename;
    case 'pacman': return 'sudo pacman -U ' + filename;
  }
}

export function fdroidRepo(channel: Channel) {
  return updates + '/fdroid/' + channel + '/repo';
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

export function fileInstructions(file: Download, channel: Channel) {
  const { url, kind } = file;
  if (typeof url !== 'string') return null;
  if (kind === 'ipa') return isIPAURL(channel, url) ? { verify: '', run: '' } : null;
  if (!/^[0-9a-f]{64}$/i.test(file.sha256)) return null;
  const filename = url.slice(url.lastIndexOf('/') + 1);
  let verify = 'sha256sum ' + filename;
  let run = '';
  switch (file.platform) {
    case 'linux': {
      const command = linuxInstallCommand(file);
      if (!command) return null;
      run = command;
      break;
    }
    case 'windows':
      if (!isReleaseURL(url) || !filename.endsWith('.exe')) return null;
      verify = 'Get-FileHash -Algorithm SHA256 -LiteralPath .\\' + filename;
      break;
    case 'macos':
      if (!isReleaseURL(url) || !filename.endsWith('.dmg')) return null;
      verify = 'shasum -a 256 ' + filename;
      break;
    case 'android':
      if (apkURL(channel, filename) !== url) return null;
      break;
  }
  return { verify, run };
}

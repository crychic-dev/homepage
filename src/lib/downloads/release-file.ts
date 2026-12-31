import { repository } from '../../links.ts';
import { channels, type Channel, type DesktopDownload, type DesktopSource } from './types.ts';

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

export function packageSource(kind: string): DesktopSource {
  if (kind === 'rpm' || kind === 'xbps') return kind;
  return kind === 'txz' ? 'slackware' : 'desktop';
}

export function linuxPackageKind(url: string, channel?: Channel) {
  if (!isReleaseURL(url)) {
    const filename = url.slice(url.lastIndexOf('/') + 1);
    if (!safeSegment(filename)) return null;
    for (const name of channels) {
      if (channel && name !== channel) continue;
      if (url === updates + '/rpm/' + name + '/packages/' + filename && filename.endsWith('.rpm')) return 'rpm';
      if (url === updates + '/xbps/' + name + '/' + filename && filename.endsWith('.xbps')) return 'xbps';
      if (url === updates + '/slackware/' + name + '/' + filename && filename.endsWith('.txz')) return 'txz';
    }
    return null;
  }
  if (url.endsWith('.AppImage')) return 'appimage';
  if (url.endsWith('.deb')) return 'deb';
  if (url.endsWith('.pkg.tar.gz') || url.endsWith('.pkg.tar.zst')) return 'pacman';
  if (url.endsWith('.tar.gz')) return 'tarball';
  if (url.endsWith('.ebuild')) return 'ebuild';
  return null;
}

type LinuxPackage = Extract<DesktopDownload, { platform: 'linux' }>;

export function linuxInstallCommand({ kind, url }: Pick<LinuxPackage, 'kind' | 'url'>, method?: string) {
  if (linuxPackageKind(url) !== kind) return null;
  const filename = url.slice(url.lastIndexOf('/') + 1);
  switch (kind) {
    case 'appimage': return 'chmod +x ' + filename + '\n./' + filename;
    case 'deb': return 'sudo apt install ./' + filename;
    case 'tarball': return 'tar -xzf ' + filename + '\n./' + filename.slice(0, -7) + '/bin/crychic';
    case 'rpm': return (method === 'rpm-zypper' ? 'sudo zypper install ./' : 'sudo dnf install ./') + filename;
    case 'txz': return 'sudo upgradepkg --install-new ' + filename;
    case 'xbps': return 'xbps-rindex -a ' + filename + '\nsudo xbps-install -R "$PWD" crychic';
    case 'ebuild': return `pkg=/var/db/repos/local/net-im/crychic-bin
sudo install -Dm644 -t "$pkg" ${filename}
sudo ebuild "$pkg/${filename}" manifest
echo "net-im/crychic-bin ~$(portageq envvar ARCH)" | sudo tee /etc/portage/package.accept_keywords/crychic-bin
sudo emerge net-im/crychic-bin`;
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

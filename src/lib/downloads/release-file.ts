import { repository } from '../../links.ts';
import type { DesktopDownload } from './types.ts';

export const updates = 'https://updates.crychic.moe';

// Check the raw path before any URL parser can collapse dot segments or backslashes.
export function safeSegment(value: string) {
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

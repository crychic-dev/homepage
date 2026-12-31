export const channels = ['stable', 'beta', 'canary'] as const;
export const platforms = ['linux', 'windows', 'macos', 'android', 'ios'] as const;
export const architectures = ['x64', 'arm64'] as const;

export type Channel = typeof channels[number];
export type Platform = typeof platforms[number];
export type Arch = typeof architectures[number];

interface Artifact {
  version: string;
  build: string;
  url: string;
  size: number;
}

export type DesktopDownload = Artifact & { sha256: string } & (
  | { platform: 'linux'; arch: Arch; kind: 'appimage' | 'deb' | 'pacman' | 'tarball' | 'rpm' | 'xbps' }
  | { platform: 'linux'; arch: 'x64'; kind: 'txz' }
  | { platform: 'linux'; arch: 'any'; kind: 'ebuild' }
  | { platform: 'windows'; arch: Arch; kind: 'setup' }
  | { platform: 'macos'; arch: 'arm64'; kind: 'dmg' }
);

export interface AndroidDownload extends Artifact {
  platform: 'android';
  arch: 'arm64';
  kind: 'apk';
  sha256: string;
  minSdkVersion: number;
}

export interface IOSDownload extends Artifact {
  platform: 'ios';
  arch: 'arm64';
  kind: 'ipa';
  minOSVersion: string;
}

export type Download = DesktopDownload | AndroidDownload | IOSDownload;

export type FeedResult =
  | { status: 'available'; downloads: Download[] }
  | { status: 'unavailable' | 'error' };

export type DesktopSource = 'desktop' | 'rpm' | 'xbps' | 'slackware';
export type Source = DesktopSource | 'android' | 'ios';

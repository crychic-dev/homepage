import { parseDocument } from 'yaml';
import type { AndroidDownload, Channel, DesktopDownload, IOSDownload } from '../types.ts';
import { apkURL, isIPAURL, isReleaseURL } from './urls.ts';

const appID = 'moe.crychic.app';
const maxAndroidVersionCode = 2_100_000_000;

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function positiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function validFile(file: unknown): file is Record<string, unknown> & { size: number; sha256: string } {
  return record(file) && positiveInteger(file.size) &&
    typeof file.sha256 === 'string' && /^[0-9a-f]{64}$/i.test(file.sha256);
}

function validVersion(value: unknown): value is string {
  return typeof value === 'string' && (
    /^\d+\.\d+\.\d+(?:-beta\.\d+)?$/.test(value) || /^canary-\d{8}\.\d{6}-[a-f0-9]{7,40}$/.test(value)
  );
}

function validBuild(value: unknown): value is string {
  return typeof value === 'string' && /^\d+(?:\.\d+){0,2}$/.test(value) &&
    value.split('.').every((part) => Number.isSafeInteger(Number(part))) && /[1-9]/.test(value);
}

// Build segments are unpadded: 2026.1227.100000 follows 2026.1227.92220.
function newer(build: string, previous: string) {
  const before = previous.split('.').map(Number);
  for (const [index, part] of build.split('.').map(Number).entries()) {
    const other = before[index] ?? 0;
    if (part !== other) return part > other;
  }
  return false;
}

function desktopFile(target: string, file: unknown, version: string, build: string): DesktopDownload | null {
  if (!validFile(file) || typeof file.url !== 'string' || !isReleaseURL(file.url)) return null;
  const { kind, url, size, sha256 } = file;
  const artifact = { version, build, url, size, sha256 };
  switch (target) {
    case 'linux_x64':
    case 'linux_arm64':
      if ((kind === 'appimage' && url.endsWith('.AppImage')) ||
          (kind === 'deb' && url.endsWith('.deb')) ||
          (kind === 'pacman' && /\.pkg\.tar\.(gz|zst)$/.test(url))) {
        return { ...artifact, platform: 'linux', arch: target === 'linux_x64' ? 'x64' : 'arm64', kind };
      }
      break;
    case 'windows_x64':
    case 'windows_arm64':
      if ((kind === 'setup' || kind === 'exe') && url.endsWith('.exe')) {
        return { ...artifact, platform: 'windows', arch: target === 'windows_x64' ? 'x64' : 'arm64', kind: 'setup' };
      }
      break;
    case 'macos_arm64':
      if (kind === 'dmg' && url.endsWith('.dmg')) {
        return { ...artifact, platform: 'macos', arch: 'arm64', kind };
      }
  }
  return null;
}

export function parseDesktop(channel: Channel, body: string): DesktopDownload[] {
  const document = parseDocument(body, { stringKeys: true, resolveKnownTags: false });
  if (document.errors.length || document.warnings.length) return [];
  const feed: unknown = document.toJS({ maxAliasCount: 0 });
  if (!record(feed) || feed.format !== 1 || feed.name !== 'Crychic' || !Array.isArray(feed.releases)) return [];

  const latest = new Map<string, DesktopDownload>();
  for (const release of feed.releases) {
    if (!record(release)) continue;
    const { build, version, targets, channel: destination = 'stable' } = release;
    // Promotions change the destination channel, not the version or package URLs.
    if (destination !== channel) continue;
    if (!validVersion(version) || !validBuild(build) || !record(targets)) continue;
    for (const [target, files] of Object.entries(targets)) {
      if (!Array.isArray(files)) continue;
      for (const file of files) {
        const download = desktopFile(target, file, version, build);
        if (!download) continue;
        const key = target + ':' + download.kind;
        const previous = latest.get(key);
        if (!previous || newer(build, previous.build)) latest.set(key, download);
      }
    }
  }
  return [...latest.values()];
}

export function parseAndroid(channel: Channel, body: string): AndroidDownload[] {
  const feed: unknown = JSON.parse(body);
  if (!record(feed) || !record(feed.packages)) return [];
  const app = feed.packages[appID];
  if (!record(app) || !record(app.versions)) return [];

  let latest: AndroidDownload | undefined;
  for (const entry of Object.values(app.versions)) {
    if (!record(entry) || !record(entry.manifest) || !validFile(entry.file)) continue;
    const { nativecode, versionName, versionCode, usesSdk } = entry.manifest;
    if (!Array.isArray(nativecode) || !nativecode.includes('arm64-v8a')) continue;
    if (!record(usesSdk) || !positiveInteger(usesSdk.minSdkVersion)) continue;
    if (!validVersion(versionName) || !positiveInteger(versionCode) || versionCode > maxAndroidVersionCode) continue;
    const url = apkURL(channel, entry.file.name);
    if (!url || (latest && versionCode <= Number(latest.build))) continue;
    latest = {
      platform: 'android', arch: 'arm64', kind: 'apk', version: versionName, build: String(versionCode),
      url, size: entry.file.size, sha256: entry.file.sha256, minSdkVersion: usesSdk.minSdkVersion,
    };
  }
  return latest ? [latest] : [];
}

export function parseIOS(channel: Channel, body: string): IOSDownload[] {
  const feed: unknown = JSON.parse(body);
  if (!record(feed) || !Array.isArray(feed.apps)) return [];
  const app = feed.apps.find((item: unknown) => record(item) && item.bundleIdentifier === appID);
  if (!record(app) || !Array.isArray(app.versions)) return [];

  let latest: IOSDownload | undefined;
  for (const entry of app.versions) {
    if (!record(entry)) continue;
    const { buildVersion, version, minOSVersion, downloadURL, size } = entry;
    if (!validBuild(buildVersion) || !validVersion(version) || !positiveInteger(size)) continue;
    if (typeof minOSVersion !== 'string' || !/^\d+\.\d+(?:\.\d+)?$/.test(minOSVersion)) continue;
    if (typeof downloadURL !== 'string' || !isIPAURL(channel, downloadURL)) continue;
    if (latest && !newer(buildVersion, latest.build)) continue;
    latest = {
      platform: 'ios', arch: 'arm64', kind: 'ipa', version, build: buildVersion,
      url: downloadURL, size, minOSVersion,
    };
  }
  return latest ? [latest] : [];
}

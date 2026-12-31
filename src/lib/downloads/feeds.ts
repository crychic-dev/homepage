import { record, positiveInteger, validFile, validBuild } from './manifest.ts';
import { validVersion } from './version.ts';
import type { AndroidDownload, Channel, DesktopDownload, DesktopSource, IOSDownload } from './types.ts';
import { apkURL, isIPAURL, isReleaseURL, linuxPackageKind, packageSource } from './release-file.ts';

const appID = 'moe.crychic.app';
const maxAndroidVersionCode = 2_100_000_000;

// Build segments are unpadded: 2026.1227.100000 follows 2026.1227.92220.
function newer(build: string, previous: string) {
  const before = previous.split('.').map(Number);
  for (const [index, part] of build.split('.').map(Number).entries()) {
    const other = before[index] ?? 0;
    if (part !== other) return part > other;
  }
  return false;
}

function desktopFile(channel: Channel, source: DesktopSource, file: unknown, version: string, build: string): DesktopDownload | null {
  if (!validFile(file) || typeof file.url !== 'string') return null;
  const { target, kind, url, size, sha256 } = file;
  const artifact = { version, build, url, size, sha256 };
  if (target === 'linux_x64' || target === 'linux_arm64' || target === 'linux_any') {
    const expected = linuxPackageKind(url, channel);
    if (!expected || expected !== kind || packageSource(expected) !== source) return null;
    if (expected === 'ebuild') return channel === 'stable' && target === 'linux_any'
      ? { ...artifact, platform: 'linux', arch: 'any', kind: expected } : null;
    if (expected === 'txz') return target === 'linux_x64'
      ? { ...artifact, platform: 'linux', arch: 'x64', kind: expected } : null;
    if (target === 'linux_any') return null;
    return { ...artifact, platform: 'linux', arch: target === 'linux_x64' ? 'x64' : 'arm64', kind: expected };
  }
  if (source !== 'desktop' || !isReleaseURL(url)) return null;
  if ((target === 'windows_x64' || target === 'windows_arm64') && kind === 'setup' && url.endsWith('.exe')) {
    return { ...artifact, platform: 'windows', arch: target === 'windows_x64' ? 'x64' : 'arm64', kind };
  }
  if (target === 'macos_arm64' && kind === 'dmg' && url.endsWith('.dmg')) {
    return { ...artifact, platform: 'macos', arch: 'arm64', kind };
  }
  return null;
}

export function parseDesktop(channel: Channel, body: string, source: DesktopSource = 'desktop'): DesktopDownload[] {
  const manifest: unknown = JSON.parse(body);
  if (!record(manifest) || manifest.format !== 1 || manifest.channel !== channel) return [];
  const { build, version, files } = manifest;
  if (!validVersion(version) || !validBuild(build) || !Array.isArray(files)) return [];
  const downloads: DesktopDownload[] = [];
  for (const file of files) {
    const download = desktopFile(channel, source, file, version, build);
    if (!download) continue;
    if (downloads.some((item) => item.kind === download.kind && item.arch === download.arch)) return [];
    downloads.push(download);
  }
  return downloads;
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

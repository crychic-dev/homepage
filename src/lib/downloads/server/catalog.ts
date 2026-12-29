import { repository } from '../../../links.ts';
import { fdroidRepo, updates } from '../release-file.ts';
import type { Channel, Download, Platform } from '../types.ts';
import { feedUrls } from '../urls.ts';

type Topic = 'flatpak' | 'linux' | 'debian' | 'arch' | 'rpm' | 'nixos' | 'gentoo' | 'void' | 'slackware'
  | 'macos' | 'windows' | 'android' | 'ios';

interface Method<System extends Platform> {
  id: string;
  topic: Topic;
  artifact?: Extract<Download, { platform: System }>['kind'];
  notes?: readonly string[];
  commands?: Record<string, string>;
  configFile?: string;
  source?: { openUrl: string; manualUrl: string; qrUrl?: string; fingerprint?: string };
  releases?: { url: string; channels: readonly Channel[]; filenamePattern: string; commandTemplate: string };
}

type Catalog = { [System in Platform]: readonly [Method<System>, ...Method<System>[]] };

const androidNotes = ['android10Arm64', 'singleChannel', 'uninstallBeforeOlderBuild'] as const;
const iosNotes = ['ios15', 'appleIdSigning', 'singleChannel', 'freeAccountRefresh7Days', 'freeAccountLimits'] as const;
const redirect = 'https://redirect.crychic.moe/';
const fingerprint = 'CD9AB1E2DB893D4822B4419FB3426B9CA7CBFCF857F0F4CC29C202C274FFA173';
const releases = repository + '/releases';
const nixPackage = 'crychic.packages.${system}.crychic';
const nixOverlay = 'crychic.overlays.default';
const cacheUrl = 'https://crychic.cachix.org';
const cacheKey = 'crychic.cachix.org-1:4m+TnbPI+CZ0NxH4elwl8YWX/9HdtwnvxgDVUdrw0cI=';
const latestStable = { url: releases + '/latest', channels: ['stable'] } as const;

export function homebrewCask(channel: Channel) {
  return 'crychic-dev/tap/crychic' + (channel === 'stable' ? '' : '@' + channel);
}

function storeSource(store: 'altstore' | 'sidestore', manualUrl: string) {
  return { openUrl: redirect + store + '/source?url=' + manualUrl, manualUrl };
}

// The first method is the platform default. A source URL describes how to add it;
// availability still comes from the selected channel's release payload.
export function installCatalog(channel: Channel) {
  const { ios } = feedUrls(channel);
  const fdroid = fdroidRepo(channel);
  const manualUrl = fdroid + '?fingerprint=' + fingerprint;
  const flatpak = updates + '/flatpak/' + channel + '.flatpakref';
  const apt = updates + '/apt/' + channel;
  const arch = updates + '/arch/' + channel;
  const rpm = updates + '/rpm/' + channel + '/crychic.repo';
  const flake = 'github:crychic-dev/crychic/' + channel;
  const flakeInput = 'inputs.crychic.url = "' + flake + '";';
  const cask = homebrewCask(channel);

  return {
    linux: [
      {
        id: 'flatpak', topic: 'flatpak', notes: ['automaticFlathubRuntime'],
        source: { openUrl: redirect + 'flatpak+https/' + flatpak.slice('https://'.length), manualUrl: flatpak },
        commands: { install: 'flatpak install --user ' + flatpak },
      },
      { id: 'appimage', topic: 'linux', artifact: 'appimage', notes: ['selfUpdating'] },
      {
        id: 'debian', topic: 'debian', artifact: 'deb',
        commands: {
          signingKey: `sudo install -d /etc/apt/keyrings
sudo curl -fsSLo /etc/apt/keyrings/crychic.gpg ${apt}/crychic.gpg`,
          repository: `sudo curl -fsSLo /etc/apt/sources.list.d/crychic.sources ${apt}/crychic.sources`,
          install: 'sudo apt update\nsudo apt install crychic',
        },
      },
      {
        id: 'arch', topic: 'arch', artifact: 'pacman', notes: ['aurTracksGit'],
        commands: {
          signingKey: `curl -fsSLO ${arch}/crychic.asc
sudo pacman-key --add crychic.asc
sudo pacman-key --lsign-key "$(gpg --with-colons --show-keys crychic.asc | awk -F: '$1 == "fpr" {print $10; exit}')"`,
          repository: `curl -fsSL ${arch}/crychic.conf | sudo tee -a /etc/pacman.conf`,
          install: 'sudo pacman -Syu crychic',
          aur: 'paru -S crychic-git',
        },
      },
      {
        id: 'rpm-dnf', topic: 'rpm', notes: ['rhel9UseFlatpakOrAppImage', 'gtk414', 'rpmFusionCodecs'],
        commands: {
          repository: 'sudo curl -fsSLo /etc/yum.repos.d/crychic.repo ' + rpm,
          install: 'sudo dnf install crychic',
        },
      },
      {
        id: 'rpm-zypper', topic: 'rpm', notes: ['tumbleweedCodecs'],
        commands: { repository: 'sudo zypper addrepo ' + rpm, install: 'sudo zypper install crychic' },
      },
      {
        id: 'nixos', topic: 'nixos', notes: ['flakeEnabledNix', 'trustedCacheUser'],
        commands: {
          run: 'nix run ' + flake,
          flakeInput,
          package: 'inputs.' + nixPackage,
          overlay: 'inputs.' + nixOverlay,
          nixPackage,
          nixOverlay,
          fetchGit: `crychic =
  let
    src = builtins.fetchGit {
      url = "${repository}";
      ref = "${channel}";
    };
  in
  import src { inherit src; };`,
          addPin: 'npins add github crychic-dev crychic --branch ' + channel,
          importPin: 'crychic = import (import ./npins).crychic { };',
          cache: `nix.settings.extra-substituters = [ "${cacheUrl}" ];
nix.settings.extra-trusted-public-keys = [
  "${cacheKey}"
];`,
          cacheOptions: `--option extra-substituters ${cacheUrl} --option extra-trusted-public-keys ${cacheKey}`,
        },
      },
      {
        id: 'gentoo', topic: 'gentoo', notes: ['localOverlay', 'glibc'],
        releases: {
          ...latestStable,
          filenamePattern: 'crychic-bin-<ver>.ebuild',
          commandTemplate: `pkg=/var/db/repos/local/net-im/crychic-bin
sudo install -Dm644 -t "$pkg" crychic-bin-<ver>.ebuild
sudo ebuild "$pkg/crychic-bin-<ver>.ebuild" manifest
echo "net-im/crychic-bin ~$(portageq envvar ARCH)" | sudo tee /etc/portage/package.accept_keywords/crychic-bin
sudo emerge net-im/crychic-bin`,
        },
      },
      {
        id: 'void', topic: 'void', notes: ['glibc'],
        commands: {
          repository: `sudo mkdir -p /etc/xbps.d
echo 'repository=${updates}/xbps/${channel}' | sudo tee /etc/xbps.d/crychic.conf`,
          install: 'sudo xbps-install -S crychic',
        },
        releases: {
          ...latestStable,
          filenamePattern: 'crychic-<ver>_1.<arch>.xbps',
          commandTemplate: `xbps-rindex -a crychic-<ver>_1.<arch>.xbps
sudo xbps-install -R "$PWD" crychic`,
        },
      },
      {
        id: 'slackware', topic: 'slackware', notes: ['x64Only', 'gtk414', 'appendSlackpkgPlusConfig'],
        configFile: '/etc/slackpkg/slackpkgplus.conf',
        commands: {
          repository: `REPOPLUS+=( crychic )
MIRRORPLUS['crychic']=${updates}/slackware/${channel}/`,
          install: `sudo slackpkg update gpg
sudo slackpkg update
sudo slackpkg install crychic`,
        },
        releases: {
          ...latestStable,
          filenamePattern: 'crychic-<ver>-x86_64-1.txz',
          commandTemplate: 'sudo upgradepkg --install-new crychic-<ver>-x86_64-1.txz',
        },
      },
      {
        id: 'tarball', topic: 'linux', notes: ['manualUpdates'],
        releases: {
          url: releases, channels: ['stable', 'beta'],
          filenamePattern: 'crychic-<ver>-linux-<arch>.tar.gz',
          commandTemplate: `tar -xzf crychic-<ver>-linux-<arch>.tar.gz
./crychic-<ver>-linux-<arch>/bin/crychic`,
        },
      },
    ],
    macos: [
      {
        id: 'dmg', topic: 'macos', artifact: 'dmg', notes: ['appleSilicon', 'dragToApplications', 'unnotarized', 'selfUpdating'],
        commands: { ifBlocked: 'xattr -dr com.apple.quarantine /Applications/Crychic.app' },
      },
      {
        id: 'homebrew', topic: 'macos', notes: ['appleSilicon', 'singleChannel'],
        commands: { install: 'brew install --cask ' + cask },
      },
      {
        id: 'nix-darwin', topic: 'macos', notes: ['appleSilicon', 'localBuild', 'nixAppsDirectory'],
        commands: {
          flakeInput,
          systemPackages: 'environment.systemPackages = [ inputs.crychic.packages.aarch64-darwin.crychic ];',
          homebrew: `homebrew = {
  enable = true;
  casks = [ "${cask}" ];
};`,
        },
      },
    ],
    windows: [
      { id: 'setup', topic: 'windows', artifact: 'setup', notes: ['runInstaller', 'selfUpdating'] },
      {
        id: 'scoop', topic: 'windows',
        commands: { install: `scoop install ${updates}/scoop/${channel}/crychic.json` },
      },
    ],
    android: [
      {
        id: 'fdroid', topic: 'android', notes: androidNotes,
        source: {
          openUrl: redirect + 'fdroidrepos/' + manualUrl.slice('https://'.length),
          manualUrl, fingerprint, qrUrl: fdroid + '/index.png',
        },
      },
      { id: 'apk', topic: 'android', artifact: 'apk', notes: androidNotes },
    ],
    ios: [
      { id: 'altstore', topic: 'ios', source: storeSource('altstore', ios), notes: iosNotes },
      { id: 'sidestore', topic: 'ios', source: storeSource('sidestore', ios), notes: iosNotes },
      { id: 'ipa', topic: 'ios', artifact: 'ipa', notes: iosNotes },
    ],
  } as const satisfies Catalog;
}

export type InstallMethod = ReturnType<typeof installCatalog>[Platform][number];

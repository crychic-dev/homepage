import { detectPlatform } from '@/lib/downloads/platform';
import type { Channel, Download, Platform, ReleasePayload } from '@/lib/downloads/types';
import type en from '@/i18n/en';

interface UserAgentData {
  platform: string;
  getHighEntropyValues?(keys: string[]): Promise<{ architecture?: string; bitness?: string; wow64?: boolean }>;
}

type Browser = Parameters<typeof detectPlatform>[0] & { userAgentData?: UserAgentData };

async function deviceInfo({ userAgent, platform, maxTouchPoints, userAgentData }: Browser) {
  const values = await userAgentData?.getHighEntropyValues?.(['architecture', 'bitness', 'wow64']).catch(() => undefined);
  const clientHints = { platform: userAgentData?.platform, ...values };
  return detectPlatform({ userAgent, platform, maxTouchPoints, clientHints });
}

const formats = { appimage: 'AppImage', deb: 'deb', pacman: 'pacman', setup: 'EXE', dmg: 'DMG', apk: 'APK', ipa: 'IPA' };
const primary = { linux: 'appimage', windows: 'setup', macos: 'dmg', android: 'apk', ios: 'ipa' } as const;

function action(label: string, run: () => void) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'flat';
  button.textContent = label;
  button.addEventListener('click', run);
  return button;
}

export function setupDownloads(section: HTMLElement) {
  const copy: typeof en.downloadMessages = JSON.parse(section.dataset.messages!);
  const picker = section.querySelector('select')!;
  const panel = section.querySelector<HTMLElement>('[role=status]')!;
  const rows = Array.from(section.querySelectorAll('details'), (details) => ({
    details,
    platform: details.dataset.platform as Platform,
    name: details.querySelector('strong')!.textContent,
    files: details.querySelector<HTMLElement>('[data-files]')!,
  }));
  const size = new Intl.NumberFormat(document.documentElement.lang, {
    style: 'unit', unit: 'megabyte', maximumFractionDigits: 1,
  });
  const device = deviceInfo(navigator);
  let pending: AbortController | undefined;

  function metadata(file: Download) {
    const meta = document.createElement('small');
    meta.textContent = file.version + ' · ' + size.format(file.size / 1_000_000);
    return meta;
  }

  function fileLink(file: Download) {
    const link = document.createElement('a');
    link.href = file.url;
    link.className = 'file';
    link.append(formats[file.kind] + ' · ' + file.arch, metadata(file));
    return link;
  }

  function recommend(file: Download, name: string) {
    const info = document.createElement('div');
    const label = document.createElement('strong');
    label.textContent = [name, formats[file.kind], file.arch].join(' · ');
    info.append(label, metadata(file));
    const link = document.createElement('a');
    link.href = file.url;
    link.className = 'flat suggested-action';
    link.textContent = copy.download;
    link.setAttribute('aria-label', copy.download + ' · ' + label.textContent);
    panel.replaceChildren(info, link);
  }

  function notice(message: string, ...actions: Node[]) {
    const label = document.createElement('span');
    label.textContent = message;
    panel.replaceChildren(label, ...actions);
  }

  function retry() {
    return action(copy.retry, load);
  }

  function showCanary() {
    picker.value = 'canary';
    picker.focus();
    load();
  }

  function render(payload: ReleasePayload, detected: Awaited<typeof device>) {
    notice(copy.choosePlatform);
    for (const { details, platform, name, files } of rows) {
      const result = payload[platform === 'ios' || platform === 'android' ? platform : 'desktop'];
      const downloads = result.status === 'available' ? result.downloads.filter((file) => file.platform === platform) : [];
      const match = detected.platform === platform;
      if (result.status === 'error') {
        files.replaceChildren(copy.failed, retry());
        if (match) notice(copy.failed, retry());
        continue;
      }
      if (!downloads.length) {
        const message = copy.unavailable.replace('{channel}', picker.selectedOptions[0].text).replace('{platform}', name);
        const alternatives = () => payload.channel === 'canary' ? [] : [action(copy.viewCanary, showCanary)];
        files.replaceChildren(message, ...alternatives());
        if (match) notice(message, ...alternatives(), details.querySelector('.guides a')!.cloneNode(true));
        continue;
      }
      files.replaceChildren(...downloads.map(fileLink));
      if (!match) continue;
      const compatible = downloads.filter((file) => file.arch === detected.arch);
      const recommended = compatible.find((file) => file.kind === primary[platform]) ?? compatible[0];
      if (recommended) {
        recommend(recommended, name);
      } else {
        const note = platform === 'macos' ? copy.appleSilicon : copy.chooseArch.replace('{platform}', name);
        notice(note, action(copy.showDownloads, () => {
          details.open = true;
          details.querySelector('summary')!.focus();
        }));
      }
    }
  }

  async function load() {
    pending?.abort();
    pending = new AbortController();
    const { signal } = pending;
    const channel = picker.value as Channel;
    notice(copy.loading);
    for (const row of rows) row.files.replaceChildren();
    try {
      const response = await fetch('/api/releases/' + channel, { signal, redirect: 'error' });
      if (!response.ok) throw new Error('Downloads unavailable');
      const payload: ReleasePayload = await response.json();
      if (payload.channel !== channel) throw new Error('Unexpected channel');
      const detected = await device;
      if (!signal.aborted) render(payload, detected);
    } catch {
      if (!signal.aborted) notice(copy.failed, retry());
    }
  }

  picker.value = 'stable';
  picker.hidden = false;
  picker.addEventListener('change', load);
  load();
}

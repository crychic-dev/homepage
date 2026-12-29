import { detectPlatform } from '@/lib/downloads/platform';
import { fileInstructions } from '@/lib/downloads/release-file';
import { readSelection, selectionUrl } from '@/lib/downloads/selection';
import type { Arch, Channel, Download, Platform, ReleasePayload } from '@/lib/downloads/types';
import type en from '@/i18n/en';

interface UserAgentData {
  platform: string;
  getHighEntropyValues?(keys: string[]): Promise<{ architecture?: string; bitness?: string; wow64?: boolean }>;
}

const formatArch = (arch: Arch) => arch === 'arm64' ? 'ARM64' : 'x64';
const size = new Intl.NumberFormat(document.documentElement.lang, {
  style: 'unit', unit: 'megabyte', maximumFractionDigits: 1,
});

function showArtifact(container: HTMLElement, files: Download[], channel: Channel, arch: Arch | null) {
  const live = container.querySelector<HTMLElement>('.live')!;
  const link = live.querySelector<HTMLAnchorElement>('[data-download]')!;
  const fileInfo = live.querySelector<HTMLElement>('[data-file]')!;
  const meta = live.querySelector('small')!;
  const picker = live.querySelector('select');
  const candidates = files.filter((file) => file.kind === container.dataset.artifact);
  live.hidden = candidates.length === 0;
  fileInfo.hidden = link.hidden = true;
  link.removeAttribute('href');
  meta.textContent = '';
  if (live.hidden) return false;

  if (picker) {
    for (const option of picker.options) option.disabled = !candidates.some((file) => file.arch === option.value);
    picker.value = arch && candidates.some((file) => file.arch === arch) ? arch : '';
  }
  const file = picker ? candidates.find((file) => file.arch === picker.value) : candidates[0];
  if (!file) return true;
  const instructions = fileInstructions(file, channel);
  if (!instructions) {
    live.hidden = true;
    return false;
  }
  link.href = file.url;
  const description = [file.version, formatArch(file.arch), size.format(file.size / 1_000_000)].join(' · ');
  meta.textContent = description;
  link.setAttribute('aria-label', link.textContent + ' · ' + description);
  if ('sha256' in file) {
    const [hash, verify, run] = fileInfo.querySelectorAll('code');
    hash.textContent = file.sha256;
    verify.textContent = instructions.verify;
    if (run) run.textContent = instructions.run;
  }
  fileInfo.hidden = link.hidden = false;
  return true;
}

export function setupDownloads(section: HTMLElement) {
  const copy: typeof en.downloadMessages = JSON.parse(section.dataset.messages!);
  const picker = section.querySelector<HTMLSelectElement>('#channel')!;
  const linuxMethod = section.querySelector<HTMLSelectElement>('#linux-method')!;
  const notice = section.querySelector<HTMLElement>('.notice')!;
  const retry = notice.querySelector<HTMLButtonElement>('[data-retry]')!;
  const canary = notice.querySelector<HTMLButtonElement>('[data-canary]')!;
  const feedback = section.querySelector<HTMLElement>('.feedback')!;
  const panels = Array.from(section.querySelectorAll<HTMLElement>('[data-platform]'));
  const links = section.querySelectorAll<HTMLAnchorElement>('[data-os], [data-method]');
  const methods = Object.fromEntries(panels.map((panel) => [panel.id,
    Array.from(panel.querySelectorAll('article'), (article) => article.id),
  ])) as Record<Platform, string[]>;
  const { userAgentData, userAgent, platform, maxTouchPoints }: Parameters<typeof detectPlatform>[0] & {
    userAgentData?: UserAgentData;
  } = navigator;
  const detect = (values = {}) => detectPlatform({
    userAgent, platform, maxTouchPoints, clientHints: { platform: userAgentData?.platform, ...values },
  });
  const device = detect();
  const url = new URL(location.href);
  const state = readSelection(url.searchParams, methods, device.platform);
  const manualArch: Partial<Record<Platform, Arch>> = {};
  let payload: ReleasePayload | null | undefined;
  let pending: AbortController | undefined;
  let resetFeedback: number;

  function render() {
    const { os, method, channel } = state;
    const panel = document.getElementById(os)!;
    const mobile = os === 'android' || os === 'ios';
    const result = payload?.[mobile ? os : 'desktop'];
    const files = result?.status === 'available' && Array.isArray(result.downloads)
      ? result.downloads.filter((file) => file.platform === os) : [];
    const arch = manualArch[os] ?? (os === device.platform ? device.arch : null);
    const article = document.getElementById(method)!;
    const artifact = article.querySelector<HTMLElement>('[data-artifact]');
    const source = article.querySelector<HTMLElement>('[data-mobile-source]');
    const available = artifact ? showArtifact(artifact, files, channel, arch) : files.length > 0;
    const loading = payload === undefined;
    const failed = !loading && (!result || result.status === 'error' ||
      (result.status === 'available' && !Array.isArray(result.downloads)));
    const missing = !loading && !failed && !available && (mobile || !!artifact);

    if (source) source.hidden = loading || missing;
    if (notice.nextElementSibling !== article) article.before(notice);
    notice.hidden = !failed && !missing && !(loading && (mobile || artifact));
    retry.hidden = !failed;
    canary.hidden = !missing || channel === 'canary';
    let message = copy.loading;
    if (failed) message = copy.failed;
    if (missing) {
      message = copy.unavailable
        .replace('{platform}', panel.querySelector('h2')!.textContent!)
        .replace('{channel}', picker.selectedOptions[0].text);
    }
    notice.querySelector('span')!.textContent = notice.hidden ? '' : message;
  }

  function select() {
    const { os, method, channel } = state;
    picker.value = channel;
    if (os === 'linux') linuxMethod.value = method;
    for (const panel of panels) {
      panel.hidden = panel.id !== os;
      for (const article of panel.querySelectorAll('article')) article.hidden = article.id !== method;
    }
    const current = selectionUrl(url, state);
    history.replaceState(history.state, '', current);
    for (const link of document.querySelectorAll<HTMLAnchorElement>('#languages a')) {
      link.search = current.search;
    }
    for (const link of links) {
      const target = (link.dataset.os ?? link.closest('[data-platform]')!.id) as Platform;
      const active = link.dataset.os ? target === os : link.dataset.method === method;
      if (active) link.setAttribute('aria-current', 'true');
      else link.removeAttribute('aria-current');
      link.href = active ? current.href : selectionUrl(url, {
        channel, os: target, method: link.dataset.method ?? methods[target][0],
      }).href;
    }
    render();
  }

  async function load() {
    pending?.abort();
    const request = new AbortController();
    pending = request;
    const { signal } = request;
    const channel = state.channel;
    payload = undefined;
    select();
    const timeout = window.setTimeout(() => request.abort(), 8000);
    try {
      const response = await fetch('/api/releases/' + channel, { signal, redirect: 'error' });
      if (!response.ok) throw new Error();
      const data: ReleasePayload = await response.json();
      if (data.channel !== channel) throw new Error();
      if (pending !== request) return;
      payload = signal.aborted ? null : data;
    } catch {
      if (pending !== request) return;
      payload = null;
    } finally {
      window.clearTimeout(timeout);
    }
    render();
  }

  async function copyCommand(button: HTMLElement) {
    const code = Array.from(button.parentElement!.querySelectorAll('code')).find((node) => node.getClientRects().length);
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code.textContent!);
      feedback.textContent = copy.copied;
    } catch {
      feedback.textContent = copy.copyFailed;
    }
    clearTimeout(resetFeedback);
    resetFeedback = window.setTimeout(() => { feedback.textContent = ''; }, 2000);
  }

  section.classList.add('enhanced');
  section.addEventListener('click', (event) => {
    const target = event.target as Element;
    const button = target.closest<HTMLElement>('.copy');
    if (button) return void copyCommand(button);
    const link = target.closest<HTMLAnchorElement>('[data-os], [data-method]');
    if (!link || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (link.dataset.os === state.os) return;
    if (link.dataset.os) state.os = link.dataset.os as Platform;
    state.method = link.dataset.method ?? methods[state.os][0];
    select();
  });
  section.addEventListener('change', (event) => {
    const target = event.target as HTMLSelectElement;
    if (target === picker) {
      state.channel = picker.value as Channel;
      void load();
    } else if (target === linuxMethod) {
      state.method = linuxMethod.value;
      select();
    } else if (target.hasAttribute('data-arch')) {
      manualArch[state.os] = target.value as Arch;
      render();
    }
  });
  retry.addEventListener('click', load);
  canary.addEventListener('click', () => {
    state.channel = 'canary';
    picker.focus();
    void load();
  });
  void load();
  userAgentData?.getHighEntropyValues?.(['architecture', 'bitness', 'wow64']).then((values) => {
    device.arch = detect(values).arch;
    render();
  }).catch(() => {});
}

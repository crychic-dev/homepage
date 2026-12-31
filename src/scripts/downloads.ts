import { fetchDownloads } from '@/lib/downloads/resolve';
import { formatVersion } from '@/lib/downloads/version';
import { detectPlatform } from '@/lib/downloads/platform';
import { linuxInstallCommand, packageSource } from '@/lib/downloads/release-file';
import { primaryDownload, readSelection, selectionUrl } from '@/lib/downloads/selection';
import type { Arch, Channel, Download, Platform, FeedResult, Source } from '@/lib/downloads/types';
import type en from '@/i18n/en';

interface UserAgentData {
  platform: string;
  getHighEntropyValues?(keys: string[]): Promise<{ architecture?: string; bitness?: string; wow64?: boolean }>;
}

const locale = document.documentElement.lang;
const size = new Intl.NumberFormat(locale, {
  style: 'unit', unit: 'megabyte', maximumFractionDigits: 1,
});

function showArtifact(container: HTMLElement, files: Download[], arch: Arch | null) {
  const live = container.querySelector<HTMLElement>('.live')!;
  const candidates = files.filter((file) => file.kind === container.dataset.artifact);
  const [first, second] = candidates;
  const file = primaryDownload(candidates, arch);
  const fileSize = (item: Download) => item.size < 100_000
    ? new Intl.NumberFormat(locale, { style: 'unit', unit: 'kilobyte', maximumFractionDigits: 1 }).format(item.size / 1000)
    : size.format(item.size / 1_000_000);
  live.hidden = !first;
  for (const link of live.querySelectorAll('a')) {
    const option = link.dataset.arch;
    const target = option ? candidates.find((item) => item.arch === option) : file;
    if (!target) {
      link.removeAttribute('href');
      continue;
    }
    link.href = target.url;
    if (option) link.querySelector('small')!.textContent = fileSize(target);
  }
  if (!first) return false;
  const [title, detail] = formatVersion(first.version, locale);
  live.querySelector('strong')!.textContent = title;
  live.querySelector('samp')!.textContent = detail;
  const picker = live.querySelector<HTMLButtonElement>('[popovertarget]');
  if (picker) picker.hidden = !second;
  if (file) {
    const label = file.arch === 'x64' ? 'x64' : 'ARM64';
    live.querySelector('small')!.textContent = (picker || file.kind === 'txz' ? label + '  ' : '') + fileSize(file);
    if (file.platform === 'linux') live.querySelector('code')!.textContent = linuxInstallCommand(file, container.closest('article')!.id);
  }
  return true;
}

export function setupDownloads(section: HTMLElement) {
  const copy: typeof en.downloadMessages = JSON.parse(section.dataset.messages!);
  const picker = section.querySelector<HTMLSelectElement>('#channel')!;
  const linuxMethod = section.querySelector<HTMLSelectElement>('#linux-method')!;
  const notice = section.querySelector<HTMLElement>('.notice')!;
  const retry = notice.querySelector<HTMLButtonElement>('[data-retry]')!;
  const alternate = notice.querySelector<HTMLButtonElement>('[data-switch]')!;
  const feedback = section.querySelector<HTMLElement>('.feedback')!;
  const panels = [...section.querySelectorAll<HTMLElement>('[data-platform]')];
  const links = section.querySelectorAll<HTMLAnchorElement>('[data-os], [data-method]');
  const methods = Object.fromEntries(panels.map((panel) => [panel.id,
    Array.from(panel.querySelectorAll('article'), (article) => article.id),
  ])) as Record<Platform, string[]>;
  const { userAgentData } = navigator as Navigator & { userAgentData?: UserAgentData };
  const device = detectPlatform(navigator, userAgentData);
  const readLocation = () => readSelection(new URLSearchParams(location.search), methods, device.platform);
  let state = readLocation();
  let current: URL;
  const manualArch: Partial<Record<Platform, Arch>> = {};
  const cache = new Map<string, FeedResult>();
  let result: FeedResult | undefined;
  let pending: AbortController | undefined;
  let resetFeedback: number;

  function updateQR() {
    if (state.method !== 'fdroid') return;
    const qr = section.querySelector<HTMLDetailsElement>('.qr')!;
    const template = qr.querySelector<HTMLTemplateElement>('[data-qr=' + state.channel + ']');
    qr.hidden = !template || result?.status !== 'available';
    const image = template?.content.querySelector('img');
    if (qr.hidden || !image) return;
    image.onerror = () => {
      template?.remove();
      image.remove();
      updateQR();
    };
    qr.append(image);
  }

  function render() {
    const { os, method, channel } = state;
    const panel = document.getElementById(os)!;
    const mobile = os === 'android' || os === 'ios';
    const files = result?.status === 'available'
      ? result.downloads.filter((file) => file.platform === os) : [];
    const arch = manualArch[os] ?? (os === device.platform ? device.arch : null);
    const article = document.getElementById(method)!;
    const artifact = article.querySelector<HTMLElement>('[data-artifact]');
    const source = article.querySelector<HTMLElement>('[data-mobile-source]');
    const available = artifact ? showArtifact(artifact, files, arch) : files.length > 0;
    const loading = !result && (mobile || !!artifact);
    const failed = result?.status === 'error';
    const missing = result?.status === 'unavailable' || (result?.status === 'available' && !available && !!artifact);

    if (source) source.hidden = !available && !(failed && channel === 'canary');
    updateQR();
    (artifact?.parentElement ?? article).prepend(notice);
    section.toggleAttribute('data-pending', loading);
    notice.hidden = !failed && !missing && !loading;
    retry.hidden = !failed;
    const next = channel === 'stable' || (mobile && channel === 'beta') ? 'canary' : 'stable';
    alternate.hidden = !missing || (mobile && channel === 'canary') ||
      cache.get(next + selectedSource())?.status === 'unavailable';
    alternate.value = next;
    alternate.textContent = next === 'stable' ? copy.viewStable : copy.viewCanary;
    let message = failed ? copy.failed : copy.loading;
    if (missing) {
      message = copy.unavailable
        .replace('{platform}', (mobile ? panel.querySelector('h2') : article.querySelector('h3'))!.textContent!)
        .replace('{channel}', picker.selectedOptions[0].text);
    }
    notice.querySelector('span')!.textContent = notice.hidden ? '' : message;
  }

  function select() {
    const { os, method, channel } = state;
    section.querySelectorAll<HTMLElement>('[popover]').forEach((menu) => menu.hidePopover?.());
    feedback.textContent = '';
    picker.value = channel;
    if (os === 'linux') linuxMethod.value = method;
    for (const panel of panels) {
      panel.hidden = panel.id !== os;
      for (const article of panel.querySelectorAll('article')) article.hidden = article.id !== method;
    }
    current = selectionUrl(new URL(location.href), state);
    // replaceState leaves :target intact when a guide is hidden and revisited.
    current.hash ||= document.getElementById(method)!.querySelector(':target')?.id ?? '';
    history.replaceState(history.state, '', current);
    for (const link of document.querySelectorAll<HTMLAnchorElement>('#languages a')) {
      link.search = current.search;
    }
    for (const link of links) {
      const target = (link.dataset.os ?? link.closest('[data-platform]')!.id) as Platform;
      const active = link.dataset.os ? target === os : link.dataset.method === method;
      link.ariaCurrent = active ? 'true' : null;
      link.href = active ? current.href : selectionUrl(current, {
        channel, os: target, method: link.dataset.method ?? methods[target][0],
      }).href;
    }
    render();
  }

  function selectedSource(): Source | undefined {
    if (state.os === 'android' || state.os === 'ios') return state.os;
    const kind = document.getElementById(state.method)!.querySelector<HTMLElement>('[data-artifact]')?.dataset.artifact;
    return kind ? packageSource(kind) : undefined;
  }

  async function load() {
    pending?.abort();
    const { channel } = state;
    const feed = selectedSource();
    const key = channel + feed;
    result = cache.get(key);
    select();
    if (result || !feed) return;
    pending = new AbortController();
    const { signal } = pending;
    const response = await fetchDownloads(channel, feed, signal);
    if (signal.aborted) return;
    result = response;
    if (result.status !== 'error') cache.set(key, result);
    render();
  }

  async function copyCommand(button: HTMLElement) {
    const code = Array.from(button.parentElement!.querySelectorAll('code')).find((node) => node.getClientRects().length);
    if (!code) return;
    let copied = true;
    try {
      await navigator.clipboard.writeText(code.textContent!);
    } catch {
      copied = false;
    }
    button.after(feedback);
    feedback.classList.toggle('copied', copied);
    feedback.textContent = copied ? copy.copied : copy.copyFailed;
    clearTimeout(resetFeedback);
    resetFeedback = window.setTimeout(() => { feedback.textContent = ''; }, 2000);
  }

  window.addEventListener('popstate', () => {
    if (current.search === location.search) return;
    state = readLocation();
    void load();
  });
  section.classList.add('enhanced');
  section.addEventListener('click', (event) => {
    const target = event.target as Element;
    const option = target.closest<HTMLAnchorElement>('[data-arch]');
    if (option) {
      manualArch[state.os] = option.dataset.arch as Arch;
      return select();
    }
    const button = target.closest<HTMLElement>('.copy');
    if (button) return void copyCommand(button);
    const link = target.closest<HTMLAnchorElement>('[data-os], [data-method]');
    if (!link || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (link.dataset.os === state.os) return;
    if (link.dataset.os) state.os = link.dataset.os as Platform;
    state.method = link.dataset.method ?? methods[state.os][0];
    void load();
  });
  section.addEventListener('change', (event) => {
    const target = event.target as HTMLSelectElement;
    if (target === picker) {
      state.channel = picker.value as Channel;
      void load();
    } else if (target === linuxMethod) {
      state.method = linuxMethod.value;
      void load();
    }
  });
  retry.addEventListener('click', load);
  alternate.addEventListener('click', () => {
    state.channel = alternate.value as Channel;
    picker.focus();
    void load();
  });
  void load();
  userAgentData?.getHighEntropyValues?.(['architecture', 'bitness', 'wow64']).then((values) => {
    device.arch = detectPlatform(navigator, values).arch;
    render();
  }).catch(() => {});
}

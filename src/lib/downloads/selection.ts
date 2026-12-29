import { channels, platforms, type Channel, type Platform } from './types.ts';

export interface Selection {
  os: Platform;
  method: string;
  channel: Channel;
}

export function readSelection(
  params: URLSearchParams,
  methods: Record<Platform, string[]>,
  detected: Platform | null,
): Selection {
  const requested = params.get('method') ?? '';
  const os = platforms.find((name) => name === params.get('os'))
    ?? platforms.find((name) => methods[name].includes(requested))
    ?? detected ?? 'linux';
  return {
    os,
    method: methods[os].includes(requested) ? requested : methods[os][0],
    channel: channels.find((name) => name === params.get('channel')) ?? 'stable',
  };
}

export function selectionUrl(url: URL, { os, method, channel }: Selection) {
  const next = new URL(url);
  if (url.searchParams.get('method') !== method) next.hash = '';
  next.searchParams.set('os', os);
  next.searchParams.set('method', method);
  next.searchParams.set('channel', channel);
  return next;
}

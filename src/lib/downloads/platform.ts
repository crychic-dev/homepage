import type { Arch, Platform } from './types.ts';

interface ClientHints {
  platform?: string;
  architecture?: string;
  bitness?: string;
  wow64?: boolean;
}

interface BrowserInfo {
  clientHints?: ClientHints;
  userAgent?: string;
  platform?: string;
  maxTouchPoints?: number;
}

function detectOS(hint: string, agent: string, touchPoints: number): Platform | null {
  if (/Windows Phone/i.test(agent)) return null;
  if (/^Android$/i.test(hint) || /\bAndroid\b/i.test(agent)) return 'android';
  if (/^(iOS|iPadOS)$/i.test(hint) || /iPhone|iPad|iPod/i.test(agent)) return 'ios';
  if (touchPoints > 1 && /MacIntel|Macintosh/i.test(agent)) return 'ios';
  if (hint) {
    switch (hint.toLowerCase()) {
      case 'linux': return 'linux';
      case 'windows': return 'windows';
      case 'macos': return 'macos';
      default: return null;
    }
  }
  if (/CrOS/i.test(agent)) return null;
  if (/Windows|Win32|Win64/i.test(agent)) return 'windows';
  if (/Macintosh|Mac OS X|MacIntel|MacARM/i.test(agent)) return 'macos';
  if (/Linux/i.test(agent)) return 'linux';
  return null;
}

function detectArch(hints: ClientHints, agent: string): Arch | null {
  const { architecture, bitness, wow64 } = hints;
  if (bitness === '32' && !wow64) return null;
  if (architecture) {
    switch (architecture.toLowerCase()) {
      case 'arm64': case 'aarch64': return 'arm64';
      case 'x64': case 'x86_64': case 'amd64': return 'x64';
      case 'arm': return bitness === '64' ? 'arm64' : null;
      case 'x86': return bitness === '64' || wow64 ? 'x64' : null;
      default: return null;
    }
  }

  // Safari reports MacIntel and Intel Mac OS X on Apple Silicon too.
  if (/\b(?:arm64|aarch64|MacARM64)\b/i.test(agent)) return 'arm64';
  if (/\b(?:x64|x86_64|amd64|WOW64)\b/i.test(agent)) return 'x64';
  return null;
}

export function detectPlatform({ clientHints = {}, userAgent = '', platform = '', maxTouchPoints = 0 }: BrowserInfo): {
  platform: Platform | null;
  arch: Arch | null;
} {
  const agent = userAgent + ' ' + platform;
  const os = detectOS(clientHints.platform ?? '', agent, maxTouchPoints);
  return { platform: os, arch: os ? detectArch(clientHints, agent) : null };
}

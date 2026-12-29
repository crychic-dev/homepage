import assert from 'node:assert/strict';
import { test } from 'node:test';
import { detectPlatform } from '../../src/lib/downloads/platform.ts';

const windows = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';
const linux = 'Mozilla/5.0 (X11; Linux x86_64; rv:129.0) Gecko/20100101 Firefox/129.0';
const safari = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15';
const android = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36';

function check(info, platform, arch) {
  assert.deepEqual(detectPlatform(info, info.clientHints), { platform, arch }, JSON.stringify(info));
}

test('high-entropy architecture and bitness override frozen desktop UAs', () => {
  for (const [platform, userAgent] of [['Windows', windows], ['Linux', linux], ['macOS', safari]]) {
    const expected = platform.toLowerCase();
    for (const [architecture, arch] of [['x86', 'x64'], ['arm', 'arm64']]) {
      check({ userAgent, clientHints: { platform, architecture, bitness: '64' } }, expected, arch);
      check({ userAgent, clientHints: { platform, architecture, bitness: '32' } }, expected, null);
      check({ userAgent, clientHints: { platform, architecture } }, expected, null);
    }
  }
  check({ clientHints: { platform: 'Windows', architecture: 'x86', bitness: '32', wow64: true } }, 'windows', 'x64');
  check({ userAgent: windows, clientHints: { platform: 'Windows', architecture: 'arm64' } }, 'windows', 'arm64');
  check({ userAgent: linux, clientHints: { architecture: 'riscv', bitness: '64' } }, 'linux', null);
  check({ userAgent: linux, clientHints: { platform: 'Linux', architecture: '' } }, 'linux', 'x64');
});

test('Android precedes Linux, without assuming all Android devices are ARM64', () => {
  check({ userAgent: android, platform: 'Linux armv8l' }, 'android', null);
  check({ userAgent: android, platform: 'Linux aarch64' }, 'android', 'arm64');
  check({ userAgent: android, clientHints: { platform: 'Linux' } }, 'android', null);
  check({ userAgent: linux, clientHints: { platform: 'Android', architecture: 'arm', bitness: '64' } }, 'android', 'arm64');
  check({ userAgent: 'Mozilla/5.0 (Linux; Android 13; x86_64)' }, 'android', 'x64');
  check({ userAgent: 'Mozilla/5.0 (Linux; Android 15; arm64-v8a)' }, 'android', 'arm64');
});

test('iOS precedes macOS on iPhones, iPads and desktop-mode Safari', () => {
  check({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_6 like Mac OS X)' }, 'ios', null);
  check({ userAgent: 'Mozilla/5.0 (iPad; CPU OS 16_0 like Mac OS X)' }, 'ios', null);
  check({ platform: 'iPhone' }, 'ios', null);
  check({ userAgent: safari, platform: 'MacIntel', maxTouchPoints: 5 }, 'ios', null);
  check({ userAgent: safari, clientHints: { platform: 'macOS' }, maxTouchPoints: 5 }, 'ios', null);
  check({ clientHints: { platform: 'iPadOS', architecture: 'arm64' } }, 'ios', 'arm64');
  check({ clientHints: { platform: 'iOS' } }, 'ios', null);
});

test('MacIntel cannot establish Apple Silicon support', () => {
  check({ userAgent: safari, platform: 'MacIntel', maxTouchPoints: 0 }, 'macos', null);
  check({ userAgent: safari, platform: 'MacIntel', maxTouchPoints: 1 }, 'macos', null);
  check({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X; x86_64)' }, 'macos', 'x64');
  check({ userAgent: 'Mozilla/5.0 (Macintosh; ARM64 Mac OS X)' }, 'macos', 'arm64');
  check({ userAgent: safari, platform: 'MacIntel', clientHints: { architecture: 'x86', bitness: '64' } }, 'macos', 'x64');
});

test('explicit Windows and Linux architecture markers work without Client Hints', () => {
  check({ userAgent: windows }, 'windows', 'x64');
  check({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; WOW64)' }, 'windows', 'x64');
  check({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; ARM64)' }, 'windows', 'arm64');
  check({ platform: 'Win32' }, 'windows', null);
  check({ userAgent: linux }, 'linux', 'x64');
  check({ userAgent: 'Mozilla/5.0 (X11; Linux aarch64)' }, 'linux', 'arm64');
  check({ platform: 'Linux amd64' }, 'linux', 'x64');
  check({ platform: 'Linux i686' }, 'linux', null);
  check({ platform: 'Linux armv7l' }, 'linux', null);
  check({ clientHints: { platform: 'Linux', bitness: '64' } }, 'linux', null);
});

test('unsupported or unidentifiable systems stay unknown', () => {
  check({}, null, null);
  check({ userAgent: 'Mozilla/5.0 (X11; FreeBSD amd64)' }, null, null);
  check({ userAgent: 'Mozilla/5.0 (X11; CrOS x86_64)', platform: 'Linux x86_64' }, null, null);
  check({ userAgent: linux, clientHints: { platform: 'Chrome OS' } }, null, null);
  check({ userAgent: 'Mozilla/5.0 (Windows Phone 10.0; Android 6.0.1)' }, null, null);
});

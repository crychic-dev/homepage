import assert from 'node:assert/strict';
import { test } from 'node:test';
import { primaryDownload, readSelection, selectionUrl } from '../../src/lib/downloads/selection.ts';
import { installCatalog } from '../../src/lib/downloads/server/catalog.ts';
import { channels } from '../../src/lib/downloads/types.ts';

const methods = Object.fromEntries(Object.entries(installCatalog('stable')).map(([os, entries]) => [
  os, entries.map(({ id }) => id),
]));
const read = (params) => readSelection(new URLSearchParams(params), methods, 'windows');

test('one package always links directly; multiple packages require an architecture match', () => {
  const intel = { arch: 'x64', url: 'x64.exe' };
  const arm = { arch: 'arm64', url: 'arm64.exe' };
  assert.equal(primaryDownload([], 'x64'), undefined);
  assert.equal(primaryDownload([arm], null), arm);
  assert.equal(primaryDownload([arm], 'x64'), arm);
  for (const files of [[intel, arm], [arm, intel]]) {
    assert.equal(primaryDownload(files, null), undefined);
    assert.equal(primaryDownload(files, 'x64'), intel);
    assert.equal(primaryDownload(files, 'arm64'), arm);
  }
});

test('the OS overrides detection and a method alone implies its platform', () => {
  assert.deepEqual(read(''), { os: 'windows', method: 'setup', channel: 'stable' });
  assert.deepEqual(read('channel=beta'), { os: 'windows', method: 'setup', channel: 'beta' });
  assert.deepEqual(read('os=linux&method=ipa'), { os: 'linux', method: 'flatpak', channel: 'stable' });
  assert.deepEqual(read('method=apk&channel=canary'), { os: 'android', method: 'apk', channel: 'canary' });
  assert.deepEqual(read('method=ipa'), { os: 'ios', method: 'ipa', channel: 'stable' });
  assert.deepEqual(read('os=constructor&method=__proto__&channel=../stable'), read(''));
  assert.equal(readSelection(new URLSearchParams(), methods, null).method, 'flatpak');
});

test('maintenance links follow the channel but stay with their method', () => {
  const url = new URL('https://crychic.moe/download/?method=homebrew#homebrew-uninstall');
  assert.equal(selectionUrl(url, read('method=homebrew&channel=beta')).hash, '#homebrew-uninstall');
  assert.equal(selectionUrl(url, read('method=dmg')).hash, '');
});

test('every OS, method and channel round-trips without changing other query parameters', () => {
  const url = new URL('https://crychic.moe/ja/download/?channel=stable&ref=readme');
  for (const [os, ids] of Object.entries(methods)) {
    for (const method of ids) {
      for (const channel of channels) {
        const selection = { os, method, channel };
        const link = selectionUrl(url, selection);
        assert.deepEqual(read(link.search), selection);
        assert.equal(link.pathname, '/ja/download/');
        assert.equal(link.searchParams.get('ref'), 'readme');
        assert.equal(link.searchParams.getAll('channel').length, 1);
      }
    }
  }
});

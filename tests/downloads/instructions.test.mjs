import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileInstructions, linuxInstallCommand } from '../../src/lib/downloads/release-file.ts';
import { parseAndroid, parseDesktop, parseIOS } from '../../src/lib/downloads/server/feeds.ts';
import { fixture } from './fixtures.mjs';

const desktop = parseDesktop('canary', fixture('canary.yaml'));
const [apk] = parseAndroid('canary', fixture('index-v2.json'));
const [ipa] = parseIOS('canary', fixture('altstore.json'));

test('verification instructions use the exact filename and native checksum command', () => {
  const commands = {
    linux: 'sha256sum ', windows: 'Get-FileHash -Algorithm SHA256 -LiteralPath .\\',
    macos: 'shasum -a 256 ', android: 'sha256sum ',
  };
  for (const file of [...desktop, apk]) {
    const instructions = fileInstructions(file, 'canary');
    assert.equal(instructions.verify, commands[file.platform] + file.url.split('/').at(-1));
    assert.equal(instructions.run, file.platform === 'linux' ? linuxInstallCommand(file) : '');
  }
  assert.deepEqual(fileInstructions(ipa, 'canary'), { verify: '', run: '' });
});

test('a different mobile channel, untrusted filename or malformed checksum cannot produce a command', () => {
  for (const file of [apk, ipa]) assert.equal(fileInstructions(file, 'stable'), null);
  for (const file of [...desktop, apk, ipa]) {
    const name = file.url.split('/').at(-1);
    for (const url of [file.url.replace(name, 'bad;' + name), 'https://example.org/' + name]) {
      assert.equal(fileInstructions({ ...file, url }, 'canary'), null);
    }
    if (file !== ipa) assert.equal(fileInstructions({ ...file, sha256: 'abcd' }, 'canary'), null);
  }
});

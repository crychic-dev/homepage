import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixture } from './fixtures.mjs';
import { parseDesktop } from '../../src/lib/downloads/feeds.ts';
import { formatVersion } from '../../src/lib/downloads/version.ts';

const dates = { en: 'Dec 29, 2026', 'zh-Hans': '2026年12月29日', 'zh-Hant': '2026年12月29日', ja: '2026年12月29日' };

for (const [locale, date] of Object.entries(dates)) {
  test(locale + ': stable and beta versions do not depend on the selected channel', () => {
    assert.deepEqual(formatVersion('0.1.1', locale), ['Crychic 0.1.1', '']);
    assert.deepEqual(formatVersion('0.1.0-beta.3', locale), ['0.1.0 Beta 3', '']);
  });

  test(locale + ': desktop and Android keep the commit on promoted Canary builds', () => {
    assert.deepEqual(formatVersion('canary-20261229.060701-771f902', locale), [date, '771f902']);
  });

  test(locale + ': iOS shows the build time without seconds', () => {
    assert.deepEqual(formatVersion('2026.1229.60701', locale), [date, '06:07']);
    assert.deepEqual(formatVersion('2026.1229.0', locale), [date, '00:00']);
  });

  test(locale + ': unknown versions remain readable', () => {
    for (const raw of ['canary-dev', '0.1.2-rc.2', 'build 31298821', '2026.1229.250000', 'canary-20260231.134506-abcde00']) {
      assert.deepEqual(formatVersion(raw, locale), [raw, '']);
    }
  });
}

test('a Canary promoted to Beta keeps its original date and short commit', () => {
  const promoted = JSON.stringify({ ...JSON.parse(fixture('canary.json')), channel: 'beta' });
  const [file] = parseDesktop('beta', promoted);
  assert.deepEqual(formatVersion(file.version, 'en'), ['Dec 29, 2026', '771f902']);
  assert.deepEqual(formatVersion(file.version + '11b79b5c85aa08f4720063032f999d476', 'en'), ['Dec 29, 2026', '771f902']);
});

test('numeric iOS stamps omit the zero before single-digit months and hours', () => {
  assert.deepEqual(formatVersion('2028.229.90003', 'en'), ['Feb 29, 2028', '09:00']);
});

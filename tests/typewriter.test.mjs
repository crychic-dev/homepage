import assert from 'node:assert/strict';
import { test } from 'node:test';
import { messages } from '../src/i18n/index.ts';
import { typingFrames } from '../src/scripts/typewriter.ts';

test('typing never splits a grapheme, including combining marks and joined characters', () => {
  const clusters = ['e\u0301', 'か\u3099', '\u{1F469}\u200D\u{1F4BB}', '字'];
  const phrase = clusters.join('');
  const frames = [...typingFrames([phrase], 'ja')];
  assert.deepEqual(frames.map(({ end }) => phrase.slice(0, end)),
    clusters.map((_, index) => clusters.slice(0, index + 1).join('')));
});

test('mixed scripts change pace within a phrase and hold only at its end', () => {
  const delays = [...typingFrames(['Go 中文あア？'], 'zh-Hans')].map(({ delay }) => delay);
  assert.deepEqual(delays, [45, 45, 45, 80, 80, 80, 80, 1600]);
});

for (const [locale, { heroPhrases, heroClosing }] of Object.entries(messages)) {
  test(locale + ' plays each complete phrase once in order and stops on the closing line', () => {
    const sequence = [...heroPhrases, heroClosing];
    assert.equal(heroPhrases.length, 4);
    assert.equal(new Set(sequence).size, 5);
    const frames = [...typingFrames(sequence, locale)];
    const completed = frames.filter(({ delay }) => delay === 1600);
    assert.deepEqual(completed.map(({ row, end }) => [row, sequence[row].slice(0, end)]),
      sequence.map((phrase, row) => [row, phrase]));
    assert.equal(frames.at(-1), completed.at(-1));
  });
}

const holdMs = 1600;
const latinMs = 45;
const cjkMs = 80;

const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}！？、。]/u;

export function* typingFrames(phrases: readonly string[], locale: string) {
  const segmenter = new Intl.Segmenter(locale);
  for (const [row, phrase] of phrases.entries()) {
    for (const { index, segment } of segmenter.segment(phrase)) {
      const end = index + segment.length;
      const delay = cjk.test(segment) ? cjkMs : latinMs;
      yield { row, end, delay: end === phrase.length ? holdMs : delay };
    }
  }
}

export function playTypewriter(container: HTMLElement) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  if (reduced.matches || !Intl.Segmenter) return;

  const rows = Array.from(container.children);
  const phrases = rows.map((row) => row.textContent);
  const frames = typingFrames(phrases, document.documentElement.lang);
  const last = rows.length - 1;
  let current = last;
  let timer: number;

  function show(row: number, end: number) {
    if (current !== row) {
      rows[current].removeAttribute('data-current');
      current = row;
      rows[row].setAttribute('data-current', '');
    }
    rows[row].children[0].textContent = phrases[row].slice(0, end);
    rows[row].setAttribute('data-remaining', phrases[row].slice(end));
  }

  function finish() {
    clearTimeout(timer);
    reduced.removeEventListener('change', finish);
    show(last, phrases[last].length);
    rows[last].removeAttribute('data-remaining');
  }

  function tick() {
    const frame = frames.next();
    if (frame.done) return finish();
    const { row, end, delay } = frame.value;
    show(row, end);
    timer = window.setTimeout(tick, delay);
  }

  reduced.addEventListener('change', finish);
  tick();
}

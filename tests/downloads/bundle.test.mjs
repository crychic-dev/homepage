import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { parse } from 'parse5';

const budgets = { home: 587, download: 5 * 1024, picker: 320, detection: 448, activation: 256 };
const dist = new URL('../../dist/', import.meta.url);

function* scripts(node) {
  if (node.tagName === 'script') {
    const src = node.attrs.find(({ name }) => name === 'src')?.value;
    if (src) {
      assert.match(src, /^\/_astro\//);
      yield readFileSync(new URL('.' + src, dist), 'utf8');
    } else {
      yield node.childNodes.map(({ value }) => value).join('');
    }
  }
  for (const child of node.childNodes ?? []) yield* scripts(child);
}

for (const prefix of ['', 'zh-hans/', 'zh-hant/', 'ja/']) {
  test('/' + prefix + ' keeps downloads off the homepage and server code out of the browser', () => {
    const pageScripts = (path) => [...scripts(parse(readFileSync(new URL(prefix + path + 'index.html', dist), 'utf8')))];
    const home = pageScripts('');
    const download = pageScripts('download/');
    if (!prefix) {
      const detection = home.shift();
      const activation = home.shift();
      assert.match(detection, /navigator.languages/);
      assert.match(activation, /replaceChildren/);
      assert.ok(gzipSync(detection).length <= budgets.detection);
      assert.ok(gzipSync(activation).length <= budgets.activation);
    }
    for (const scripts of [home, download]) {
      const picker = scripts.pop();
      assert.match(picker, /#languages/);
      assert.ok(gzipSync(picker).length <= budgets.picker);
    }
    assert.equal(home.length, 1);
    assert.match(home[0], /data-typewriter/);
    assert.ok(gzipSync(home[0]).length <= budgets.home);
    assert.doesNotMatch(home[0], /fetch\(|api\/releases|DateTimeFormat/);

    const js = download.join('\n');
    assert.match(js, /updates\.crychic\.moe/);
    assert.doesNotMatch(js, /·/);
    assert.match(js, /index-v2\.json/);
    assert.doesNotMatch(js, /\/api\/|data-typewriter|parseDocument|YAMLParseError|flatpakref|scoop install|pacman-key/);
    const bytes = download.reduce((total, script) => total + gzipSync(script).length, 0);
    assert.ok(bytes <= budgets.download, bytes + ' bytes gzip exceeds ' + budgets.download);
  });
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';

test('service worker cache đủ file của app và không trỏ tới file thiếu', () => {
  const sw = readFileSync('sw.js', 'utf8');
  const listed = [...sw.matchAll(/'\.\/([^']+)'/g)].map((m) => m[1]);
  for (const file of listed) assert.ok(existsSync(file), file);
  for (const dir of ['js', 'css', 'icons']) {
    for (const file of readdirSync(dir, { recursive: true }).filter((f) => f.includes('.'))) {
      assert.ok(listed.includes(`${dir}/${file}`), `thiếu ${dir}/${file}`);
    }
  }
});

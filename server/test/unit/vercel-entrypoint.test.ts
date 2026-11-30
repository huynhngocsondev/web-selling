import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('Vercel entrypoint imports the runtime bootstrap so cart readiness is initialized', () => {
  const source = readFileSync(new URL('../../api/index.mts', import.meta.url), 'utf8');

  assert.match(source, /from ['"]\.\.\/src\/index\.js['"]/);
  assert.doesNotMatch(source, /from ['"]\.\.\/src\/app\.js['"]/);
});

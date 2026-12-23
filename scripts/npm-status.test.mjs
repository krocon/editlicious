import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compare, status } from './npm-status.mjs';

test('versions compare by their numbers, not as text', () => {
  assert.equal(compare('1.3.0', '1.4.1'), -1);
  assert.equal(compare('1.10.0', '1.9.9'), 1);
  assert.equal(compare('2.0.0', '2.0.0'), 0);
  assert.equal(compare('1.4.1-beta.1', '1.4.1'), 0);
  assert.equal(compare('latest', '1.0.0'), null);
});

test('the status names both versions and never fails', () => {
  assert.equal(status('1.4.1', '1.4.1').state, 'same');
  const behind = status('1.4.1', '1.3.0');
  assert.equal(behind.state, 'behind');
  assert.match(behind.text, /is at 1\.3\.0, the app at 1\.4\.1/);
  assert.equal(status('1.4.1', '1.5.0').state, 'ahead');
  assert.equal(status('1.4.1', null).state, 'unknown');
  assert.equal(status('1.4.1', undefined).state, 'unknown');
});

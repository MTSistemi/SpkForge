import { test } from 'node:test';
import assert from 'node:assert/strict';
import { knownModels } from '@spkforge/spk';
import { findModels } from '../src/models.ts';

const find = (text: string) => findModels(knownModels(), text).map((m) => m.model);

test('a model is found however it is typed', () => {
  for (const text of ['DS920+', 'ds920+', 'ds 920 plus', 'DS-920+', '920+', 'Synology DS920+', 'DiskStation DS920+']) assert.equal(find(text)[0], 'DS920+', text);
  assert.equal(find('DS923 plus')[0], 'DS923+');
  assert.deepEqual(find('ds9999'), []);
});

test('models with DSM 7 come first, and the ones without are still listed', () => {
  assert.deepEqual(find('ds213'), ['DS213j', 'DS213', 'DS213+', 'DS213air']);
});

test('too little text lists nothing, and a broad search stays short', () => {
  assert.deepEqual(find(''), []);
  assert.deepEqual(find('d'), []);
  assert.equal(find('ds').length, 20);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseFountain, toSceneList } from '../src/script/fountain.js';
import { extractOffline } from '../src/script/extract.js';
import { breakdownToStoryboard } from '../src/script/toStoryboard.js';
import { validateStoryboard } from '../src/schema/storyboard.schema.js';
import { BeatListSchema, beatsOffline } from '../src/script/beats.js';
import { beatsToShots } from '../src/script/shotsFromBeats.js';

const list = toSceneList(parseFountain(readFileSync(new URL('../examples/cafe.fountain', import.meta.url), 'utf8')));
const scene = list.scenes[0];
const breakdown = extractOffline(scene);
const key = BeatListSchema.parse(JSON.parse(readFileSync(new URL('../samples/cafe.beats.json', import.meta.url), 'utf8')));

test('answer key is valid and has 6 beats', () => {
  assert.equal(key.beats.length, 6);
});

test('offline beats find at least 5 of the 6 answer-key lines', () => {
  const found = new Set(beatsOffline(scene, breakdown).beats.map(b => b.line));
  const hits = key.beats.filter(b => found.has(b.line)).length;
  assert.ok(hits >= 5, `found ${hits} of 6 beats`);
});

test('one valid shot per beat', () => {
  const doc = breakdownToStoryboard({ projectTitle: list.title, scene, breakdown });
  doc.shots = beatsToShots(doc, key, { time: '09:00' });
  const result = validateStoryboard(doc);
  assert.ok(result.success, JSON.stringify(result.errors));
  assert.equal(doc.shots.length, 6);
});

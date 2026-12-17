#!/usr/bin/env node
// Score beats against the answer key: precision, recall, who and shot-size agreement.
//   node scripts/score-beats.mjs <beats.json | script.fountain> [--key samples/cafe.beats.json]
// Give a .fountain file to score the offline rules (beatsOffline) on the key's scene.
import { readFileSync } from 'node:fs';
import { BeatListSchema, beatsOffline } from '../src/script/beats.js';
import { scoreBeats } from '../src/script/scoreBeats.js';
import { loadScript, flag } from './lib/script.mjs';

const args = process.argv.slice(2);
const input = args[0];
const keyFile = flag(args, 'key', 'samples/cafe.beats.json');
if (!input || input.startsWith('--')) {
    console.error('Usage: node scripts/score-beats.mjs <beats.json | script.fountain> [--key samples/cafe.beats.json]');
    process.exit(1);
}
const key = BeatListSchema.parse(JSON.parse(readFileSync(keyFile, 'utf8')));
let predicted;
if (input.endsWith('.fountain')) {
    const s = loadScript(input);
    const i = s.scenes.findIndex(sc => sc.number === key.scene_number);
    predicted = beatsOffline(s.scenes[i], s.breakdowns[i], { cast: s.cast });
}
else
    predicted = BeatListSchema.parse(JSON.parse(readFileSync(input, 'utf8')));
const r = scoreBeats(predicted, key);
console.log(`Beats vs ${keyFile} (scene ${key.scene_number})`);
console.log(`  matched ${r.matched} of ${r.key_beats} key beats · predicted ${r.predicted_beats}`);
console.log(`  precision ${r.precision} · recall ${r.recall} · F1 ${r.f1}`);
console.log(`  who agrees ${r.who_agreement} · shot size agrees ${r.shot_size_agreement} · intensity MAE ${r.intensity_mae}`);
if (r.missed_lines.length) console.log(`  missed lines: ${r.missed_lines.join(', ')}`);
if (r.extra_lines.length) console.log(`  extra lines: ${r.extra_lines.join(', ')}`);
for (const d of r.disagreements) console.log(`  line ${d.line}: who ${d.who[0]} vs ${d.who[1]} · shot ${d.shot_size[0]} vs ${d.shot_size[1]}`);
console.log(r.matched >= Math.min(5, r.key_beats) ? 'PASS  at least 5 of the key beats found' : 'FAIL  fewer than 5 key beats found');

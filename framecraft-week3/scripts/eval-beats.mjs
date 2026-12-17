#!/usr/bin/env node
// Pass B eval: ask Claude for the beats with one prompt variant, score against the answer key.
// Costs money (about $0.03 a run). Key only in .env:
//   node --env-file=.env scripts/eval-beats.mjs --variant v2 [--runs 3] [--script examples/cafe.fountain] [--key samples/cafe.beats.json]
// Prints one Markdown row per run for docs/john/pass-b-log.md and saves each answer under out/passb/.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { BeatListSchema } from '../src/script/beats.js';
import { buildBeatsRequest, parseBeatsResponse, PROMPT_VARIANTS } from '../src/script/beatsPrompt.js';
import { scoreBeats } from '../src/script/scoreBeats.js';
import { callClaude, MODEL } from './lib/claude.mjs';
import { loadScript, flag } from './lib/script.mjs';

const args = process.argv.slice(2);
const variant = flag(args, 'variant', 'v2');
const runs = Number(flag(args, 'runs', '1'));
const key = BeatListSchema.parse(JSON.parse(readFileSync(flag(args, 'key', 'samples/cafe.beats.json'), 'utf8')));
const s = loadScript(flag(args, 'script', 'examples/cafe.fountain'));
const i = s.scenes.findIndex(sc => sc.number === key.scene_number);
if (!PROMPT_VARIANTS[variant] || !(runs >= 1)) {
    console.error(`Use --variant ${Object.keys(PROMPT_VARIANTS).join('|')} and --runs 1 or more`);
    process.exit(1);
}
mkdirSync('out/passb', { recursive: true });
console.log(`| variant | change | run | matched | precision | recall | who | shot size | intensity MAE | missed | extra |`);
console.log(`|---|---|---|---|---|---|---|---|---|---|---|`);
for (let run = 1; run <= runs; run++) {
    const response = await callClaude(buildBeatsRequest(s.scenes[i], s.breakdowns[i], { variant }));
    const beats = parseBeatsResponse(response);
    const file = `out/passb/${variant}_run${run}_${Date.now()}.json`;
    writeFileSync(file, JSON.stringify({ model: response.model ?? MODEL, variant, usage: response.usage, ...beats }, null, 2));
    const r = scoreBeats(beats, key);
    console.log(`| ${variant} | ${PROMPT_VARIANTS[variant].label} | ${run} | ${r.matched}/${r.key_beats} | ${r.precision} | ${r.recall} | ${r.who_agreement} | ${r.shot_size_agreement} | ${r.intensity_mae} | ${r.missed_lines.join(' ') || '-'} | ${r.extra_lines.join(' ') || '-'} |`);
}

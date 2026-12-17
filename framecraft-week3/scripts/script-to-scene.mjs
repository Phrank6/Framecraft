#!/usr/bin/env node
// Script → one storyboard scene file per scene, one framed shot per beat (offline, no AI).
// Usage: node scripts/script-to-scene.mjs <script.fountain> [--out <dir>]   (default dir: out/)
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { parseFountain, toSceneList } from '../src/script/fountain.js';
import { extractOffline } from '../src/script/extract.js';
import { breakdownToStoryboard, timeForScene } from '../src/script/toStoryboard.js';
import { beatsOffline } from '../src/script/beats.js';
import { beatsToShots, addMissingCast } from '../src/script/shotsFromBeats.js';
import { validateStoryboard, serializeStoryboard } from '../src/schema/storyboard.schema.js';

const args = process.argv.slice(2);
const outIdx = args.indexOf('--out');
const outDir = outIdx >= 0 ? args[outIdx + 1] : 'out';
const file = args.find((a, i) => !a.startsWith('--') && (outIdx < 0 || i !== outIdx + 1));
if (!file || !outDir) {
    console.error('Usage: node scripts/script-to-scene.mjs <script.fountain> [--out <dir>]');
    process.exit(1);
}
if (!existsSync(file)) {
    console.error(`No such script: ${file}`);
    process.exit(1);
}

const list = toSceneList(parseFountain(readFileSync(file, 'utf8')));
const breakdowns = list.scenes.map(scene => extractOffline(scene));
// Everyone named anywhere in the script, so a character who only acts in a later scene is still recognised.
const cast = [...new Set(list.scenes.flatMap((s, i) => [...s.speakers, ...breakdowns[i].characters.map(c => c.name)]))];
mkdirSync(outDir, { recursive: true });
console.log(`${list.title} · ${list.scenes.length} scene${list.scenes.length === 1 ? '' : 's'}`);
const width = Math.max(0, ...list.scenes.map(s => s.heading.length));
for (const [i, scene] of list.scenes.entries()) {
    const beats = beatsOffline(scene, breakdowns[i], { cast });
    const doc = breakdownToStoryboard({ projectTitle: list.title, scene, breakdown: addMissingCast(breakdowns[i], beats) });
    if (beats.beats.length)   // no beats (no characters): keep the starter wide shot
        doc.shots = beatsToShots(doc, beats, { time: timeForScene(scene.time_of_day) });
    const result = validateStoryboard(doc);
    if (!result.success) {
        console.error(`  Scene ${scene.number} is not valid: ${result.errors.map(e => `${e.path} ${e.message}`).join('; ')}`);
        process.exitCode = 1;
        continue;
    }
    const outFile = join(outDir, `${doc.scene.id}.storyboard.json`);
    writeFileSync(outFile, serializeStoryboard(result.data));
    console.log(`  Scene ${scene.number}  ${scene.heading.padEnd(width)}  ${beats.beats.length} beats → ${result.data.shots.length} shots → ${outFile}`);
}

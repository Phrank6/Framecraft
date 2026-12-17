#!/usr/bin/env node
// Script → one storyboard scene file per scene, one framed shot per beat (offline, no AI).
// Usage: node scripts/script-to-scene.mjs <script.fountain> [--out <dir>]   (default dir: out/)
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { buildBeatScene } from '../src/script/scriptToScene.js';
import { validateStoryboard, serializeStoryboard } from '../src/schema/storyboard.schema.js';
import { loadScript, flag } from './lib/script.mjs';

const args = process.argv.slice(2);
const outDir = flag(args, 'out', 'out');
const file = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--out');
if (!file) {
    console.error('Usage: node scripts/script-to-scene.mjs <script.fountain> [--out <dir>]');
    process.exit(1);
}
let script;
try {
    script = loadScript(file);
}
catch (error) {
    console.error(error.message);
    process.exit(1);
}
mkdirSync(outDir, { recursive: true });
console.log(`${script.title} · ${script.scenes.length} scene${script.scenes.length === 1 ? '' : 's'}`);
const width = Math.max(0, ...script.scenes.map(s => s.heading.length));
for (const [i, scene] of script.scenes.entries()) {
    const { doc, beats } = buildBeatScene({ projectTitle: script.title, scene, breakdown: script.breakdowns[i], cast: script.cast });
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

#!/usr/bin/env node
// Character question generator v0: what the script states (SCRIPT) + questions about the rest (max 6).
//   node scripts/character-questions.mjs <script.fountain> [--character MAYA] [--ai] [--out out/questions]
// Offline by default. --ai asks Claude (costs money; key only in .env, run with node --env-file=.env).
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { questionsOffline, buildQuestionRequest, parseQuestionResponse } from '../src/script/characterQuestions.js';
import { loadScript, flag } from './lib/script.mjs';

const args = process.argv.slice(2);
const file = args[0];
if (!file || file.startsWith('--')) {
    console.error('Usage: node scripts/character-questions.mjs <script.fountain> [--character NAME] [--ai] [--out out/questions]');
    process.exit(1);
}
const ai = args.includes('--ai');
const outDir = flag(args, 'out', 'out/questions');
const s = loadScript(file);
const only = flag(args, 'character', null)?.toUpperCase();
const names = only ? [only] : s.cast;
const callClaude = ai ? (await import('./lib/claude.mjs')).callClaude : null;
mkdirSync(outDir, { recursive: true });
for (const name of names) {
    let set, dropped = [];
    if (ai)
        ({ set, dropped } = parseQuestionResponse(await callClaude(buildQuestionRequest(name, s.scenes)), name, s.scenes));
    else
        set = questionsOffline(name, s.scenes);
    const out = join(outDir, `${name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.questions.json`);
    writeFileSync(out, JSON.stringify(set, null, 2) + '\n');
    const stated = set.profile.filter(p => p.tag === 'SCRIPT').map(p => `${p.field}=${p.value}`).join('; ') || 'nothing';
    console.log(`${name}: script states ${stated} → ${set.questions.length} questions (${set.questions.map(q => q.field).join(', ')}) → ${out}`);
    for (const d of dropped)
        console.log(`  dropped "${d.text}" (${d.field}): ${d.reason}`);
}

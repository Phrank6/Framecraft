import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseFountain, toSceneList } from '../src/script/fountain.js';
import { extractOffline } from '../src/script/extract.js';
import { BeatListSchema } from '../src/script/beats.js';
import { buildBeatsRequest, parseBeatsResponse, PROMPT_VARIANTS, BEATS_JSON_SCHEMA } from '../src/script/beatsPrompt.js';
import { scoreBeats } from '../src/script/scoreBeats.js';
import { statedFacts, questionsOffline, buildQuestionRequest, parseQuestionResponse, cleanQuestions, QuestionSetSchema, QUESTIONS_JSON_SCHEMA, MAX_QUESTIONS } from '../src/script/characterQuestions.js';
import { callClaude, responseJSON } from '../scripts/lib/claude.mjs';

const load = f => toSceneList(parseFountain(readFileSync(new URL(`../examples/${f}`, import.meta.url), 'utf8')));
const cafe = load('cafe.fountain');
const john = load('test-john.fountain');
const scene1 = cafe.scenes[0];
const key = BeatListSchema.parse(JSON.parse(readFileSync(new URL('../samples/cafe.beats.json', import.meta.url), 'utf8')));
const asResponse = obj => ({ content: [{ type: 'text', text: JSON.stringify(obj) }], stop_reason: 'end_turn' });

/** Structured outputs: every object closed, every property required, no min/max keywords. */
function assertStrictSchema(schema, path = '$') {
    for (const k of ['minimum', 'maximum', 'minItems', 'maxItems', 'minLength', 'maxLength'])
        assert.ok(!(k in schema), `${path} uses ${k}`);
    if (schema.type === 'object') {
        assert.equal(schema.additionalProperties, false, `${path} must set additionalProperties:false`);
        assert.deepEqual([...schema.required].sort(), Object.keys(schema.properties).sort(), `${path} must require every property`);
        for (const [k, v] of Object.entries(schema.properties))
            assertStrictSchema(v, `${path}.${k}`);
    }
    if (schema.items)
        assertStrictSchema(schema.items, `${path}[]`);
}

// ---------- Pass B prompt ----------
test('Pass B: request uses structured outputs, a strict schema, Pass A list and numbered lines', () => {
    const req = buildBeatsRequest(scene1, extractOffline(scene1));
    assert.equal(req.output_config.format.type, 'json_schema');
    assert.equal(req.output_config.effort, 'medium');
    assertStrictSchema(req.output_config.format.schema);
    assert.equal(req.model, undefined, 'the model is chosen where the request is sent');
    const text = req.messages[0].content;
    assert.match(text, /Characters \(Pass A\): LEO \(30s\), MAYA \(20s\)/);
    assert.match(text, /^13:     Morning\. The usual\?$/m);
    assert.match(text, /^21:     \(quietly\)$/m);
});

test('Pass B: each variant changes exactly one thing from the one before', () => {
    const { v0, v1, v2 } = PROMPT_VARIANTS;
    assert.ok(v1.system.startsWith(v0.system) && v1.system.includes('Example 1'));
    assert.ok(!v0.system.includes('Example 1'));
    assert.ok(v2.system.includes('One beat per script line') && !v1.system.includes('One beat per script line'));
    assert.equal(v2.system.replace(/One beat per script line[^\n]*\n/, ''), v1.system);
    assert.throws(() => buildBeatsRequest(scene1, extractOffline(scene1), { variant: 'v9' }), /Unknown prompt variant/);
});

test('Pass B: examples do not leak the café answer key', () => {
    for (const v of Object.values(PROMPT_VARIANTS))
        assert.doesNotMatch(v.system, /MAYA|LEO|flat white|café|cafe/i);
});

test('Pass B: response parsing renumbers IDs, upper-cases names and rejects bad intensity', () => {
    const beats = parseBeatsResponse(asResponse({ scene_number: 1, beats: [
        { id: 'x', line: 16, who: ['Maya'], action: 'orders', to_whom: ['leo'], emotion: 'polite', intensity: 0.3, shot_size: 'medium', tag: 'stated' },
        { id: 'y', line: 8, who: ['LEO'], action: 'wipes', to_whom: [], emotion: 'calm', intensity: 0.2, shot_size: 'wide', tag: 'stated' },
    ] }));
    assert.deepEqual(beats.beats.map(b => [b.id, b.line, b.who[0]]), [['beat_01', 8, 'LEO'], ['beat_02', 16, 'MAYA']]);
    assert.deepEqual(beats.beats[1].to_whom, ['LEO']);
    assert.throws(() => parseBeatsResponse({ scene_number: 1, beats: [{ line: 8, who: ['LEO'], action: 'a', to_whom: [], emotion: 'calm', intensity: 1.4, shot_size: 'wide', tag: 'stated' }] }));
    assert.throws(() => parseBeatsResponse({ content: [] }), /no text block/);
    assert.deepEqual(Object.keys(BEATS_JSON_SCHEMA.properties.beats.items.properties), Object.keys(key.beats[0]));
});

// ---------- scorer ----------
test('score: the key against itself is perfect', () => {
    const r = scoreBeats(key, key);
    assert.deepEqual([r.precision, r.recall, r.f1, r.who_agreement, r.shot_size_agreement, r.intensity_mae], [1, 1, 1, 1, 1, 0]);
});

test('score: missing, extra and disagreeing beats', () => {
    const pred = { scene_number: 1, beats: [
        ...key.beats.slice(0, 4),                                   // 8, 10, 13, 16
        { ...key.beats[4], who: ['LEO'], shot_size: 'close' },     // 18: who and size differ
        { ...key.beats[0], id: 'beat_09', line: 12 },               // extra: the character cue line
    ] };
    const r = scoreBeats(pred, key);
    assert.equal(r.matched, 5);
    assert.equal(r.precision, 0.833);
    assert.equal(r.recall, 0.833);
    assert.equal(r.f1, 0.833);
    assert.deepEqual(r.missed_lines, [22]);
    assert.deepEqual(r.extra_lines, [12]);
    assert.equal(r.who_agreement, 0.8);
    assert.equal(r.shot_size_agreement, 0.8);
    assert.deepEqual(r.disagreements, [{ line: 18, who: ['LEO', 'LEO+MAYA'], shot_size: ['close', 'medium'] }]);
    assert.deepEqual(scoreBeats({ scene_number: 1, beats: [] }, key).f1, 0);
});

// ---------- character questions ----------
test('questions: stated facts for Maya, Leo and Jake, with lines', () => {
    assert.deepEqual(statedFacts('MAYA', cafe.scenes), [{ field: 'age', value: '20s', tag: 'SCRIPT', line: 10 }, { field: 'fashion', value: 'ochre jumper', tag: 'SCRIPT', line: 10 }]);
    assert.deepEqual(statedFacts('LEO', cafe.scenes).map(f => [f.field, f.value]), [['age', '30s'], ['fashion', 'dark apron']]);
    assert.deepEqual(statedFacts('JAKE', john.scenes).map(f => [f.field, f.value, f.line]), [['age', '40s', 8], ['fashion', 'grey suit, loosened tie', 8]]);
});

test('questions: offline sets for Maya and Jake never ask about what the script states', () => {
    for (const [name, scenes] of [['MAYA', cafe.scenes], ['JAKE', john.scenes]]) {
        const set = questionsOffline(name, scenes);
        const stated = new Set(set.profile.map(p => p.field));
        assert.ok(set.questions.length >= 1 && set.questions.length <= MAX_QUESTIONS);
        assert.ok(set.questions.every(q => !stated.has(q.field) && q.options.length >= 3 && q.options.length <= 4 && q.why));
        assert.deepEqual(set.questions.map(q => q.field), ['personality', 'body_type', 'hair', 'posture']);
    }
});

test('questions: a character the script says nothing about gets 6 questions', () => {
    const s = toSceneList(parseFountain('INT. ROOM - DAY\n\nSAM\nHi.\n')).scenes;
    assert.equal(questionsOffline('SAM', s).questions.length, 6);
});

test('questions: hand-written samples/maya.questions.json is valid and agrees with the generator', () => {
    const sample = QuestionSetSchema.parse(JSON.parse(readFileSync(new URL('../samples/maya.questions.json', import.meta.url), 'utf8')));
    assert.deepEqual(sample.profile, statedFacts('MAYA', cafe.scenes));
    assert.deepEqual(sample.questions.map(q => q.field), questionsOffline('MAYA', cafe.scenes).questions.map(q => q.field));
});

test('questions: schema refuses a question about a stated field or a repeated field', () => {
    const profile = [{ field: 'age', value: '20s', tag: 'SCRIPT', line: 10 }];
    const q = { field: 'hair', text: 'Hair?', options: ['a', 'b', 'c'], why: 'w' };
    assert.equal(QuestionSetSchema.safeParse({ character: 'X', profile, questions: [q] }).success, true);
    assert.equal(QuestionSetSchema.safeParse({ character: 'X', profile, questions: [{ ...q, field: 'age' }] }).success, false);
    assert.equal(QuestionSetSchema.safeParse({ character: 'X', profile, questions: [q, q] }).success, false);
});

test('questions: cleanQuestions enforces every rule in code', () => {
    const profile = statedFacts('MAYA', cafe.scenes);
    const q = (field, n = 4) => ({ field, text: `${field}?`, options: ['a', 'b', 'c', 'd', 'e'].slice(0, n), why: 'w' });
    const { kept, dropped } = cleanQuestions([q('fashion'), q('hair'), q('hair'), q('posture', 2), q('posture', 5), q('mood'), q('personality')], profile);
    assert.deepEqual(kept.map(k => k.field), ['hair', 'personality']);
    assert.deepEqual(dropped.map(d => d.reason), ['the script already states it', 'second question about the same field', '2 options (need 3–4)', '5 options (need 3–4)', 'unknown field']);
    const many = cleanQuestions(['personality', 'body_type', 'hair', 'posture', 'age', 'fashion'].map(f => q(f)), []);
    assert.equal(many.kept.length, 6);
});

test('questions: Claude request is strict and lists the stated facts and script lines', () => {
    const req = buildQuestionRequest('MAYA', cafe.scenes);
    assertStrictSchema(QUESTIONS_JSON_SCHEMA);
    assert.equal(req.output_config.format.schema, QUESTIONS_JSON_SCHEMA);
    assert.match(req.system, /at most 6 questions/);
    assert.match(req.messages[0].content, /age: 20s \(line 10\)\nfashion: ochre jumper \(line 10\)/);
    assert.match(req.messages[0].content, /^22: MAYA: First quiet morning in a week\.$/m);
    assert.match(req.messages[0].content, /^26: Maya steps out/m);
});

test('questions: Claude answers are cleaned — a question about Maya\'s clothes is dropped', () => {
    const { set, dropped } = parseQuestionResponse(asResponse({
        inferred: [{ field: 'personality', value: 'tired but warm' }, { field: 'age', value: '25' }],
        questions: [
            { field: 'fashion', text: 'What does Maya wear?', options: ['a', 'b', 'c'], why: 'w' },
            { field: 'hair', text: 'Maya\'s hair?', options: ['Long', 'Short', 'Bun'], why: 'Not stated.' },
        ],
    }), 'MAYA', cafe.scenes);
    assert.deepEqual(set.questions.map(q => q.field), ['hair']);
    assert.deepEqual(dropped.map(d => d.field), ['fashion']);
    assert.deepEqual(set.profile.map(p => [p.field, p.tag]), [['age', 'SCRIPT'], ['fashion', 'SCRIPT'], ['personality', 'INFERRED']]);
});

// ---------- the Claude helper (mocked client, no network) ----------
test('callClaude adds the model and server-side fallbacks, and refuses to return bad endings', async () => {
    let sent;
    const client = res => ({ beta: { messages: { create: async body => { sent = body; return res; } } } });
    const ok = asResponse({ a: 1 });
    assert.equal(await callClaude({ max_tokens: 10, messages: [] }, { client: client(ok) }), ok);
    assert.equal(sent.model, 'claude-opus-5-5');
    assert.deepEqual(sent.betas, ['server-side-fallback-2026-07-01']);
    assert.equal(sent.fallbacks, 'default');
    assert.deepEqual(responseJSON(ok), { a: 1 });
    await assert.rejects(callClaude({}, { client: client({ stop_reason: 'refusal', stop_details: { category: 'cyber' }, content: [] }) }), /declined \(cyber\)/);
    await assert.rejects(callClaude({}, { client: client({ stop_reason: 'max_tokens', content: [] }) }), /max_tokens/);
});

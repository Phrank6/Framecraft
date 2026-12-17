import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseFountain, toSceneList } from '../src/script/fountain.js';
import { extractOffline } from '../src/script/extract.js';
import { BeatListSchema, BeatSchema, beatsOffline } from '../src/script/beats.js';
import { beatsToShots, addMissingCast, SHOT_SPECS, cameraDistance } from '../src/script/shotsFromBeats.js';
import { breakdownToStoryboard } from '../src/script/toStoryboard.js';
import { buildBeatScene, scriptCast } from '../src/script/scriptToScene.js';
import { validateStoryboard } from '../src/schema/storyboard.schema.js';
import { SceneBreakdownSchema } from '../src/script/extract.js';

const cafe = toSceneList(parseFountain(readFileSync(new URL('../examples/cafe.fountain', import.meta.url), 'utf8')));
const [scene1, scene2] = cafe.scenes;
const cast = ['LEO', 'MAYA'];
const sceneFrom = text => toSceneList(parseFountain(text)).scenes[0];

// ---------- beatsOffline ----------
test('beats: café scene 1 gives exactly the 6 answer-key lines', () => {
    const { beats } = beatsOffline(scene1, extractOffline(scene1));
    assert.deepEqual(beats.map(b => b.line), [8, 10, 13, 16, 18, 22]);
    assert.deepEqual(beats.map(b => b.id), ['beat_01', 'beat_02', 'beat_03', 'beat_04', 'beat_05', 'beat_06']);
});

test('beats: shot sizes follow the rules (first wide, after a parenthetical close, else medium)', () => {
    const { beats } = beatsOffline(scene1, extractOffline(scene1));
    assert.deepEqual(beats.map(b => b.shot_size), ['wide', 'medium', 'medium', 'medium', 'medium', 'close']);
});

test('beats: who, to_whom and the parenthetical emotion', () => {
    const byLine = Object.fromEntries(beatsOffline(scene1, extractOffline(scene1)).beats.map(b => [b.line, b]));
    assert.deepEqual(byLine[13].who, ['LEO']);
    assert.deepEqual(byLine[13].to_whom, ['MAYA']);
    assert.deepEqual(byLine[18].who, ['LEO', 'MAYA']);
    assert.equal(byLine[22].emotion, 'quietly');
    assert.equal(byLine[18].emotion, 'happy');
    assert.equal(byLine[8].action, 'LEO (30s), in a dark apron, wipes the counter beside a pastry display.');
    assert.equal(byLine[18].action, 'Leo sets a ceramic mug on a saucer in front of her. Maya wraps both hands around the cup and smiles.');
    assert.ok(Object.values(byLine).every(b => b.tag === 'stated'));
});

test('beats: scene 2 with the whole-script cast resolves "She waves" to Maya (inferred)', () => {
    const { beats } = beatsOffline(scene2, extractOffline(scene2), { cast });
    assert.deepEqual(beats.map(b => [b.line, b.who.join('+'), b.tag]), [[26, 'MAYA', 'stated'], [29, 'LEO', 'stated'], [31, 'MAYA', 'inferred']]);
});

test('beats: without the cast, scene 2 only knows Leo and skips lines it cannot place', () => {
    const { beats } = beatsOffline(scene2, extractOffline(scene2));
    assert.deepEqual(beats.map(b => b.line), [29]);
});

test('beats: lines of one speech merge into one beat; a parenthetical starts a new one', () => {
    const s = sceneFrom('INT. ROOM - NIGHT\n\nANNA\nI waited.\nAll night.\n(beat)\nYou never came.\n');
    const { beats } = beatsOffline(s, extractOffline(s));
    assert.deepEqual(beats.map(b => b.line), [4, 7]);
    assert.match(beats[0].action, /I waited\. All night\./);
    assert.equal(beats[1].shot_size, 'close');
});

test('beats: strong words and "!" raise intensity and make the shot close', () => {
    const s = sceneFrom('INT. ROOM - NIGHT\n\nANNA (30s) sits.\n\nANNA\nHello.\n\nANNA slams the door.\n\nANNA\nGet out!\n');
    const byLine = Object.fromEntries(beatsOffline(s, extractOffline(s)).beats.map(b => [b.line, b]));
    assert.equal(byLine[8].intensity, 0.8);
    assert.equal(byLine[8].shot_size, 'close');
    assert.equal(byLine[11].intensity, 0.6);
    assert.equal(byLine[6].intensity, 0.3);
    assert.equal(byLine[6].shot_size, 'medium');
});

test('beats: names with regex characters and names inside other words', () => {
    const s = sceneFrom('INT. ROOM - DAY\n\nMR. LEE (60s) reads. Leeward winds blow.\n\nMR. LEE\nQuiet.\n');
    const { beats } = beatsOffline(s, extractOffline(s));
    assert.deepEqual(beats.map(b => [b.line, b.who.join()]), [[3, 'MR. LEE'], [6, 'MR. LEE']]);
});

test('beats: a scene with no characters gives an empty, valid list', () => {
    const s = sceneFrom('EXT. FIELD - DAY\n\nWind moves the grass.\n');
    assert.deepEqual(beatsOffline(s, extractOffline(s)), { scene_number: 1, beats: [] });
});

test('beat schema rejects out-of-range intensity, unknown shot sizes and empty who', () => {
    const ok = { id: 'beat_01', line: 3, who: ['A'], action: 'x', to_whom: [], emotion: 'calm', intensity: 0.5, shot_size: 'wide', tag: 'stated' };
    assert.equal(BeatSchema.safeParse(ok).success, true);
    assert.equal(BeatSchema.safeParse({ ...ok, intensity: 1.2 }).success, false);
    assert.equal(BeatSchema.safeParse({ ...ok, shot_size: 'extreme' }).success, false);
    assert.equal(BeatSchema.safeParse({ ...ok, who: [] }).success, false);
    assert.equal(BeatListSchema.safeParse({ scene_number: 1, beats: [ok], extra: 1 }).success, false);
});

// ---------- beatsToShots ----------
const beat = (over = {}) => ({ id: 'beat_01', line: 5, who: ['MAYA'], action: 'sits down', to_whom: [], emotion: 'calm', intensity: 0.2, shot_size: 'medium', tag: 'stated', ...over });
const char = (name, x, z, { yaw = 0, height = 1.75 } = {}) => ({ id: `obj_char_${name.toLowerCase()}`, kind: 'character', label: name, asset: { kind: 'procedural', generator: 'avatar' }, transform: { position: [x, 0, z], rotation_deg: [0, yaw, 0], scale: [1, 1, 1] }, character: { name, height_m: height, pose: 'standing' }, locked: false, source: { tag: 'stated' } });
const docWith = objects => ({ objects });

test('shots: camera distances match the guide (wide 5.5 m, medium 2.75 m, close 2.7 m)', () => {
    assert.equal(cameraDistance('wide').toFixed(2), '5.49');
    assert.equal(cameraDistance('medium').toFixed(2), '2.75');
    assert.equal(cameraDistance('close').toFixed(2), '2.73');
    assert.deepEqual(Object.fromEntries(Object.entries(SHOT_SPECS).map(([k, v]) => [k, v.lens_mm])), { wide: 24, medium: 35, close: 85 });
});

test('shots: medium on Maya aims at 75% of her height from +Z, rounded to 2 decimals', () => {
    const [shot] = beatsToShots(docWith([char('Leo', -1, 1.6), char('Maya', 0, 1.6, { height: 1.68 })]), { scene_number: 1, beats: [beat()] }, { time: '09:00' });
    assert.deepEqual(shot.camera, { position: [0, 1.26, 4.35], target: [0, 1.26, 1.6] });
    assert.equal(shot.lens_mm, 35);
    assert.equal(shot.time, '09:00');
    assert.equal(shot.aspect, '16:9');
    assert.equal(shot.description, 'medium on MAYA (line 5)');
    assert.equal(shot.script_line, 'MAYA sits down');
});

test('shots: wide aims at 1.0 m; close at 92% of height; two-shots aim between the characters', () => {
    const doc = docWith([char('Leo', -1, 1.6), char('Maya', 0, 1.6)]);
    const shots = beatsToShots(doc, { scene_number: 1, beats: [
        beat({ id: 'beat_01', shot_size: 'wide', who: ['LEO'] }),
        beat({ id: 'beat_02', shot_size: 'close' }),
        beat({ id: 'beat_03', who: ['LEO', 'MAYA'] }),
    ] });
    assert.deepEqual(shots[0].camera.target, [-1, 1, 1.6]);
    assert.deepEqual(shots[0].camera.position, [-1, 1, 7.09]);
    assert.deepEqual(shots[1].camera.target, [0, 1.61, 1.6]);
    assert.deepEqual(shots[2].camera.target, [-0.5, 1.31, 1.6]);
    assert.deepEqual(shots.map(s => [s.id, s.number]), [['shot_01', 1], ['shot_02', 2], ['shot_03', 3]]);
    assert.equal(shots[2].description, 'medium on LEO & MAYA (line 5)');
});

test('shots: the camera goes in front of a turned character (yaw 90 faces +X)', () => {
    const [shot] = beatsToShots(docWith([char('Maya', 0, 1.6, { yaw: 90 })]), { scene_number: 1, beats: [beat()] });
    assert.deepEqual(shot.camera.position, [2.75, 1.31, 1.6]);
});

test('shots: unknown names fall back to all characters, then to the origin', () => {
    const [a] = beatsToShots(docWith([char('Leo', -1, 1.6), char('Maya', 1, 1.6)]), { scene_number: 1, beats: [beat({ who: ['GHOST'] })] });
    assert.deepEqual(a.camera.target, [0, 1.31, 1.6]);
    const [b] = beatsToShots(docWith([]), { scene_number: 1, beats: [beat({ who: ['GHOST'], shot_size: 'wide' })] });
    assert.deepEqual(b.camera.target, [0, 1, 0]);
});

test('shots: script_line never repeats the name and is cut at 140 characters', () => {
    const doc = docWith([char('Maya', 0, 1.6)]);
    const [a, b] = beatsToShots(doc, { scene_number: 1, beats: [beat({ action: 'MAYA (20s) sits.' }), beat({ id: 'beat_02', action: 'says "' + 'x'.repeat(200) + '"' })] });
    assert.equal(a.script_line, 'MAYA (20s) sits.');
    const [c] = beatsToShots(doc, { scene_number: 1, beats: [beat({ action: 'She waves without looking back.', tag: 'inferred' })] });
    assert.equal(c.script_line, 'She waves without looking back.');
    const [d] = beatsToShots(docWith([char('Jake', 0, 1.6)]), { scene_number: 1, beats: [beat({ who: ['JAKE'], action: 'says "I\'m Jake."' })] });
    assert.equal(d.script_line, 'JAKE says "I\'m Jake."');
    assert.equal(b.script_line.length, 140);
    assert.ok(b.script_line.endsWith('…'));
});

test('addMissingCast adds beat characters the breakdown lacks, as inferred, without changing the input', () => {
    const bd = extractOffline(scene2);
    const beats = beatsOffline(scene2, bd, { cast });
    const out = addMissingCast(bd, beats);
    assert.deepEqual(bd.characters.map(c => c.name), ['LEO']);
    assert.deepEqual(out.characters.map(c => [c.name, c.tag, c.line]), [['LEO', 'stated', 28], ['MAYA', 'inferred', null]]);
    assert.ok(SceneBreakdownSchema.safeParse(out).success);
});

test('scene 2 end to end: 3 beats → 3 valid shots, Maya shots aim at Maya', () => {
    const bd0 = extractOffline(scene2);
    const beats = beatsOffline(scene2, bd0, { cast });
    const doc = breakdownToStoryboard({ projectTitle: cafe.title, scene: scene2, breakdown: addMissingCast(bd0, beats) });
    doc.shots = beatsToShots(doc, beats, { time: '09:00' });
    assert.ok(validateStoryboard(doc).success);
    const maya = doc.objects.find(o => o.character?.name === 'Maya');
    assert.deepEqual(doc.shots.map(s => s.description), ['wide on MAYA (line 26)', 'medium on LEO (line 29)', 'medium on MAYA (line 31)']);
    assert.equal(doc.shots[2].camera.target[0], maya.transform.position[0]);
});

test('buildBeatScene (command and editor): café gives 6 + 3 shots; a scene without characters keeps the starter shot', () => {
    const bds = cafe.scenes.map(s => extractOffline(s));
    const c = scriptCast(cafe.scenes, bds);
    assert.deepEqual(c, ['LEO', 'MAYA']);
    const out = cafe.scenes.map((scene, i) => buildBeatScene({ projectTitle: cafe.title, scene, breakdown: bds[i], cast: c }));
    assert.deepEqual(out.map(o => o.doc.shots.length), [6, 3]);
    assert.ok(out.every(o => validateStoryboard(o.doc).success));
    assert.equal(out[0].doc.shots[0].time, '09:00');
    const empty = toSceneList(parseFountain('EXT. FIELD - DAY\n\nWind moves the grass.\n')).scenes[0];
    const { doc, beats } = buildBeatScene({ projectTitle: 'X', scene: empty, breakdown: extractOffline(empty) });
    assert.equal(beats.beats.length, 0);
    assert.deepEqual(doc.shots.map(s => s.description), ['Wide shot (starter camera)']);
});

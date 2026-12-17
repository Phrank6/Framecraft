import { z } from 'zod';

/**
 * Beats: the small moments of a scene. One beat = who does what, to whom,
 * with which emotion, how strongly (0 = very calm, 1 = very strong), on which
 * script line, and how big the shot of it should be.
 *
 * beatsOffline(scene, breakdown) finds them with rules only (no network).
 * The Claude version ("Pass B") is in beatsPrompt.js; both return the same
 * shape, checked by BeatListSchema. Fields match samples/cafe.beats.json.
 */
export const ShotSizeSchema = z.enum(['wide', 'medium', 'close']);

export const BeatSchema = z.strictObject({
    id: z.string().regex(/^beat_\d{2,}$/, 'Beat IDs look like beat_01'),
    line: z.number().int().positive(),
    who: z.array(z.string().min(1)).min(1),
    action: z.string().min(1),
    to_whom: z.array(z.string().min(1)),
    emotion: z.string().min(1),
    intensity: z.number().min(0).max(1),
    shot_size: ShotSizeSchema,
    // stated = the script names who does it; inferred = a guess (e.g. "She" resolved to a name)
    tag: z.enum(['stated', 'inferred']),
});

export const BeatListSchema = z.strictObject({
    scene_number: z.number().int().positive(),
    beats: z.array(BeatSchema),
});

/** Words that set the emotion and intensity, strongest first. First match wins. */
const EMOTION_WORDS = [
    [/\b(screams?|gasps?|freezes|jumps|stares in horror)\b/i, 'shocked', 0.8],
    [/\b(shouts?|yells?|slams?|snaps?|storms?|punch(es)?|throws?)\b/i, 'angry', 0.8],
    [/\b(sobs?|cries|weeps?|tears up)\b/i, 'sad', 0.7],
    [/\b(laughs?|grins?|smiles?|beams?)\b/i, 'happy', 0.4],
    [/\b(sighs?|slumps?|rubs? (his|her|their) eyes)\b/i, 'tired', 0.3],
    [/\b(whispers?|hesitates?|pauses?)\b/i, 'hesitant', 0.3],
];
const CLOSE_AT = 0.7;
const PRONOUN_START = /^(he|she|they)\b/i;

/** Only the sentences that name one of `who` (the set description around them is dropped). */
function sentencesAbout(text, who) {
    const sentences = text.split(/(?<=[.!?])\s+/);
    const kept = sentences.filter(s => namesIn(s, who).length);
    return kept.length ? kept.join(' ') : text;
}

const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const round1 = n => Math.round(n * 10) / 10;

/** Character names in the order they appear in `text`; a name inside a longer matched name ("LEE" in "MR. LEE") is dropped. */
function namesIn(text, names) {
    const hits = [];
    for (const name of names) {
        const m = new RegExp(`(?<![\\w])${escapeRe(name)}(?![\\w])`, 'i').exec(text);
        if (m)
            hits.push({ name, at: m.index });
    }
    return hits
        .filter(h => !hits.some(o => o !== h && o.name.length > h.name.length && new RegExp(`(?<![\\w])${escapeRe(h.name)}(?![\\w])`, 'i').test(o.name)))
        .sort((a, b) => a.at - b.at)
        .map(h => h.name);
}

function feeling(text, { emotion = 'neutral', intensity = 0.3 } = {}) {
    const hit = EMOTION_WORDS.find(([re]) => re.test(text));
    let e = hit ? hit[1] : emotion, v = hit ? hit[2] : intensity;
    if (text.includes('!'))
        v += 0.3;
    return { emotion: e, intensity: round1(Math.min(1, v)) };
}

/**
 * Rules (Frank's, Week 3):
 *  - each dialogue speech is one beat (who = the speaker); lines of one speech merge
 *  - each action line that names a character is one beat
 *  - an action line starting with He/She/They goes to the last character named in an action (tag inferred)
 *  - first beat wide; after a parenthetical or intensity >= 0.7 close; else medium
 * `cast` adds names known from other scenes (e.g. MAYA in a scene where she never speaks).
 */
export function beatsOffline(scene, breakdown, { cast = [] } = {}) {
    const names = [...new Set([...breakdown.characters.map(c => c.name), ...scene.speakers, ...cast].map(n => n.toUpperCase()))];
    const raw = [];
    const present = new Set();
    let lastNamed = null;   // last character named in an action line
    let paren = null;       // parenthetical waiting for the next dialogue line
    let speech = null;      // the beat of the speech being read (for merging lines)
    for (const el of scene.elements) {
        if (el.type === 'character') {
            speech = null;
            paren = null;
            present.add(el.name);
            continue;
        }
        if (el.type === 'parenthetical') {
            paren = el.text.replace(/^\(|\)$/g, '').trim();
            speech = null;
            continue;
        }
        if (el.type === 'dialogue') {
            if (speech && !paren) {
                speech.spoken.push(el.text);
                speech.action = `says "${speech.spoken.join(' ')}"`;
                Object.assign(speech, feeling(`${speech.paren ?? ''} ${speech.spoken.join(' ')}`, speech.base));
                continue;
            }
            const base = paren ? { emotion: paren, intensity: 0.4 } : { emotion: 'neutral', intensity: 0.3 };
            speech = { line: el.line, who: [el.character], action: `says "${el.text}"`, to_whom: [...present].filter(n => n !== el.character), tag: 'stated', paren, afterParen: Boolean(paren), spoken: [el.text], base, ...feeling(`${paren ?? ''} ${el.text}`, base) };
            raw.push(speech);
            paren = null;
            continue;
        }
        speech = null;
        paren = null;
        if (el.type !== 'action')
            continue;
        const who = namesIn(el.text, names);
        if (who.length) {
            who.forEach(n => present.add(n));
            lastNamed = who[who.length - 1];
            const action = sentencesAbout(el.text, who);
            raw.push({ line: el.line, who, action, to_whom: [], tag: 'stated', afterParen: false, ...feeling(action, { emotion: 'calm', intensity: 0.2 }) });
        }
        else if (lastNamed && PRONOUN_START.test(el.text))
            raw.push({ line: el.line, who: [lastNamed], action: el.text, to_whom: [], tag: 'inferred', afterParen: false, ...feeling(el.text, { emotion: 'calm', intensity: 0.2 }) });
    }
    const beats = raw.map((b, i) => ({
        id: `beat_${String(i + 1).padStart(2, '0')}`,
        line: b.line,
        who: b.who,
        action: b.action,
        to_whom: b.to_whom,
        emotion: b.emotion,
        intensity: b.intensity,
        shot_size: i === 0 ? 'wide' : b.afterParen || b.intensity >= CLOSE_AT ? 'close' : 'medium',
        tag: b.tag,
    }));
    return BeatListSchema.parse({ scene_number: scene.number, beats });
}

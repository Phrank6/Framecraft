import { z } from 'zod';

/**
 * Character question generator v0 (task T2.1).
 *
 * 1. statedFacts(character, scenes): what the script already says about a
 *    character (age, clothes, hair, …), each tagged SCRIPT with its line.
 * 2. Questions only about what is missing: at most 6, each with 3–4 ready
 *    answers to click, so filling a profile is fast.
 *
 * Two ways to get the questions, same shape (QuestionSetSchema):
 *  - questionsOffline(): a fixed question bank, no network.
 *  - buildQuestionRequest() + parseQuestionResponse(): Claude writes questions
 *    that fit the script. Code (cleanQuestions), not the prompt, enforces the
 *    rules: never ask about a SCRIPT field, no duplicates, 3–4 options, max 6.
 *
 * Tags: SCRIPT = written in the script, USER = the user chose it,
 * INFERRED = the AI guessed it. Chang's interview screen renders this JSON.
 */
export const FIELDS = ['age', 'personality', 'fashion', 'body_type', 'hair', 'posture'];
export const MAX_QUESTIONS = 6;
const Field = z.enum(FIELDS);

export const ProfileEntrySchema = z.strictObject({
    field: Field,
    value: z.string().min(1),
    tag: z.enum(['SCRIPT', 'USER', 'INFERRED']),
    line: z.number().int().positive().nullable(),
});
export const QuestionSchema = z.strictObject({
    field: Field,
    text: z.string().min(1),
    options: z.array(z.string().min(1)).min(3).max(4),
    why: z.string().min(1),
});
export const QuestionSetSchema = z.strictObject({
    character: z.string().min(1),
    profile: z.array(ProfileEntrySchema),
    questions: z.array(QuestionSchema).max(MAX_QUESTIONS),
}).superRefine((set, ctx) => {
    const stated = new Set(set.profile.filter(p => p.tag === 'SCRIPT').map(p => p.field));
    const asked = new Set();
    set.questions.forEach((q, i) => {
        if (stated.has(q.field))
            ctx.addIssue({ code: 'custom', path: ['questions', i, 'field'], message: `The script already states ${q.field}` });
        if (asked.has(q.field))
            ctx.addIssue({ code: 'custom', path: ['questions', i, 'field'], message: `Two questions about ${q.field}` });
        asked.add(q.field);
    });
});

// ---------- 1. what the script states ----------
/** Keyword rules per field; checked in this order, so "short grey hair" is hair, not body type. */
const FIELD_WORDS = [
    ['hair', /\b(hair|bald|beard|moustache|mustache|ponytail|braids?|bun|curls|dreadlocks|buzz cut|fringe|bangs)\b/i],
    ['fashion', /\b(jumper|sweater|hoodie|jacket|(rain)?coat|suit|apron|dress|skirt|shirt|t-shirt|flannel|jeans|uniform|scarf|hat|cap|boots|sneakers|blazer|cardigan|overalls|tie|scrubs|robe)\b/i],
    ['body_type', /\b(tall|short|stocky|slim|skinny|heavyset|muscular|petite|lanky|broad|wiry|plump)\b/i],
    ['posture', /\b(hunched|slouch(ed|ing)?|upright|stooped|limp(s|ing)?|ramrod)\b/i],
    ['personality', /\b(nervous|confident|shy|cheerful|grumpy|anxious|bold|gentle|cocky|timid|warm|cold|stern|playful)\b/i],
];
const AGE = /\((\d{1,2}0?s|\d{1,2})\)/;
const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const tidy = s => s.trim().replace(/[.!?]$/, '').replace(/^(in|wearing|with)\s+(a|an|the)?\s*/i, '').trim();

/**
 * Facts about one character, from every action sentence that names them.
 * A sentence is split at commas, so "JAKE (40s), grey suit, loosened tie, sits…"
 * gives age 40s and fashion "grey suit, loosened tie".
 */
export function statedFacts(name, scenes) {
    const facts = new Map();
    const add = (field, value, line) => {
        const f = facts.get(field);
        if (!f)
            facts.set(field, { field, value, tag: 'SCRIPT', line });
        else if (!f.value.split(', ').includes(value))
            f.value = `${f.value}, ${value}`;
    };
    const nameRe = new RegExp(`(?<![\\w])${escapeRe(name)}(?![\\w])`, 'i');
    for (const scene of scenes) {
        for (const el of scene.elements) {
            if (el.type !== 'action')
                continue;
            for (const sentence of el.text.split(/(?<=[.!?])\s+/).filter(s => nameRe.test(s))) {
                const age = sentence.match(new RegExp(`${escapeRe(name)}\\s*${AGE.source}`, 'i'));
                if (age)
                    add('age', age[1], el.line);
                for (const part of sentence.split(',').slice(1)) {
                    const hit = FIELD_WORDS.find(([, re]) => re.test(part));
                    // A clause that is the action itself ("sits on a bench …") starts with a verb, not a description.
                    if (hit && part.trim().split(/\s+/).length <= 5)
                        add(hit[0], tidy(part), el.line);
                }
            }
        }
    }
    return FIELDS.filter(f => facts.has(f)).map(f => facts.get(f));
}

// ---------- 2a. offline question bank ----------
const BANK = {
    age: { text: n => `About how old is ${n}?`, options: ['Teens', '20s', '30s–40s', '50s or older'], why: 'The script does not give an age, and age changes the whole 3D model.' },
    personality: { text: n => `How does ${n} come across to other people?`, options: ['Quiet and thoughtful', 'Warm and chatty', 'Guarded', 'Restless and impatient'], why: 'The script shows what they do, not who they are; personality guides pose and expression.' },
    fashion: { text: n => `What does ${n} usually wear?`, options: ['Casual (jeans, hoodie)', 'Smart casual', 'Formal (suit, dress)', 'Work uniform'], why: 'The script does not describe their clothes, which show in every shot.' },
    body_type: { text: n => `What is ${n}'s build?`, options: ['Slim', 'Average', 'Athletic', 'Heavyset'], why: 'The script does not give a build, which the 3D stand-in needs.' },
    hair: { text: n => `What is ${n}'s hair like?`, options: ['Short', 'Shoulder-length', 'Long', 'Tied back or covered'], why: 'The script does not describe their hair; it changes the silhouette in every frame.' },
    posture: { text: n => `How does ${n} usually stand and sit?`, options: ['Relaxed, a little slouched', 'Upright and composed', 'Hunched or closed-off', 'Restless, shifting often'], why: 'Posture shows in nearly every frame and the script does not describe it.' },
};
const display = name => name.charAt(0) + name.slice(1).toLowerCase();

export function questionsOffline(name, scenes) {
    const profile = statedFacts(name, scenes);
    const stated = new Set(profile.map(p => p.field));
    const questions = FIELDS.filter(f => !stated.has(f)).slice(0, MAX_QUESTIONS)
        .map(f => ({ field: f, text: BANK[f].text(display(name)), options: [...BANK[f].options], why: BANK[f].why }));
    return QuestionSetSchema.parse({ character: name.toUpperCase(), profile, questions });
}

// ---------- 2b. Claude version ----------
export const QUESTIONS_JSON_SCHEMA = {
    type: 'object',
    additionalProperties: false,
    required: ['inferred', 'questions'],
    properties: {
        inferred: { type: 'array', description: 'Careful guesses from the script context; only when the script strongly suggests them', items: { type: 'object', additionalProperties: false, required: ['field', 'value'], properties: {
                    field: { type: 'string', enum: FIELDS },
                    value: { type: 'string' },
                } } },
        questions: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['field', 'text', 'options', 'why'], properties: {
                    field: { type: 'string', enum: FIELDS },
                    text: { type: 'string', description: 'One short question to the user' },
                    options: { type: 'array', items: { type: 'string' }, description: '3 or 4 short, clearly different answers that fit this script' },
                    why: { type: 'string', description: 'One sentence: what the script leaves open' },
                } } },
    },
};

export function buildQuestionRequest(name, scenes, { model } = {}) {
    const profile = statedFacts(name, scenes);
    const nameRe = new RegExp(`(?<![\\w])${escapeRe(name)}(?![\\w])`, 'i');
    const lines = scenes.flatMap(s => s.elements.filter(el => (el.type === 'action' && nameRe.test(el.text)) || el.character === name.toUpperCase())
        .map(el => `${el.line}: ${el.type === 'dialogue' ? `${name.toUpperCase()}: ` : ''}${el.text}`));
    const stated = profile.map(p => `${p.field}: ${p.value} (line ${p.line})`).join('\n') || 'nothing';
    return {
        ...(model ? { model } : {}),
        max_tokens: 4000,
        system: 'You help a storyboard artist finish a character profile before a 3D stand-in is built. ' +
            `Profile fields: ${FIELDS.join(', ')}. Ask ONLY about fields the script does not state; never ask about a stated field. ` +
            `Ask at most ${MAX_QUESTIONS} questions, at most one per field, most useful first. Each question gets 3 or 4 short, clearly different answers that fit this script's world, ` +
            'so the user can answer with one click. "why" says in one sentence what the script leaves open. ' +
            'Put a field in "inferred" only if the script strongly suggests it; keep inferred values short.',
        messages: [{ role: 'user', content: `Character: ${name.toUpperCase()}\n\nStated in the script:\n${stated}\n\nEvery script line about ${name.toUpperCase()}:\n${lines.join('\n')}` }],
        output_config: { effort: 'medium', format: { type: 'json_schema', schema: QUESTIONS_JSON_SCHEMA } },
    };
}

/** Enforce the rules on any list of questions. Returns what was kept and why the rest was dropped. */
export function cleanQuestions(questions, profile) {
    const stated = new Set(profile.filter(p => p.tag === 'SCRIPT').map(p => p.field));
    const kept = [], dropped = [];
    const asked = new Set();
    for (const q of questions) {
        const options = [...new Set((q.options ?? []).map(o => o.trim()).filter(Boolean))];
        const reason = !FIELDS.includes(q.field) ? 'unknown field'
            : stated.has(q.field) ? 'the script already states it'
                : asked.has(q.field) ? 'second question about the same field'
                    : options.length < 3 || options.length > 4 ? `${options.length} options (need 3–4)`
                        : kept.length >= MAX_QUESTIONS ? `more than ${MAX_QUESTIONS} questions` : null;
        if (reason)
            dropped.push({ field: q.field, text: q.text, reason });
        else {
            asked.add(q.field);
            kept.push({ field: q.field, text: q.text, options, why: q.why });
        }
    }
    return { kept, dropped };
}

/** Validate Claude's answer and apply the rules in code. Returns { set, dropped }. */
export function parseQuestionResponse(responseOrJson, name, scenes) {
    let data = responseOrJson;
    if (responseOrJson?.content) {
        const block = responseOrJson.content.find(b => b.type === 'text');
        if (!block)
            throw new Error('Question response had no text block');
        data = JSON.parse(block.text);
    }
    const profile = statedFacts(name, scenes);
    const stated = new Set(profile.map(p => p.field));
    const inferred = [];
    for (const i of data.inferred ?? []) {
        if (FIELDS.includes(i.field) && !stated.has(i.field) && i.value?.trim() && !inferred.some(x => x.field === i.field))
            inferred.push({ field: i.field, value: i.value.trim(), tag: 'INFERRED', line: null });
    }
    const { kept, dropped } = cleanQuestions(data.questions ?? [], profile);
    return { set: QuestionSetSchema.parse({ character: name.toUpperCase(), profile: [...profile, ...inferred], questions: kept }), dropped };
}

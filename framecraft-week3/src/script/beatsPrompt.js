import { BeatListSchema } from './beats.js';
import { sceneToNumberedText } from './extract.js';

/**
 * Pass B: Claude finds the beats of a scene, using Pass A's character and prop
 * list (extract.js). Same output shape as beatsOffline, checked by BeatListSchema.
 *
 * Built in the extract.js pattern: a pure request builder (testable offline)
 * plus a response parser. Sending happens in scripts/lib/claude.mjs, never in
 * the browser, so the key stays on the machine running the script.
 *
 * PROMPT_VARIANTS change ONE thing at a time, so each eval run shows what helped:
 *   v0  role + definitions + shot-size rules
 *   v1  v0 + two worked examples (few-shot; deliberately not the café scene)
 *   v2  v1 + an explicit "one beat per line, cite the dialogue line" rule
 */

/** JSON Schema for structured outputs: additionalProperties:false on every object, no min/max keywords. */
export const BEATS_JSON_SCHEMA = {
    type: 'object',
    additionalProperties: false,
    required: ['scene_number', 'beats'],
    properties: {
        scene_number: { type: 'integer' },
        beats: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['id', 'line', 'who', 'action', 'to_whom', 'emotion', 'intensity', 'shot_size', 'tag'], properties: {
                    id: { type: 'string', description: 'beat_01, beat_02, … in script order' },
                    line: { type: 'integer', description: 'Script line number the beat comes from' },
                    who: { type: 'array', items: { type: 'string' }, description: 'Character names in capitals who act or speak' },
                    action: { type: 'string', description: 'What they do, in a short present-tense phrase' },
                    to_whom: { type: 'array', items: { type: 'string' }, description: 'Characters the action or line is aimed at; empty if none' },
                    emotion: { type: 'string', description: 'One word' },
                    intensity: { type: 'number', description: '0 = very calm … 1 = very strong' },
                    shot_size: { type: 'string', enum: ['wide', 'medium', 'close'] },
                    tag: { type: 'string', enum: ['stated', 'inferred'] },
                } } },
    },
};

const ROLE = 'You are a script supervisor breaking a screenplay scene into beats for a 3D storyboard. ' +
    'A beat is one small moment of action: who does what, to whom, with which emotion, and how strongly ' +
    '(intensity 0 = very calm, 1 = very strong). Use the character names exactly as Pass A lists them, in capitals. ' +
    'Tag a beat "stated" when the script names who does it; "inferred" when you resolve a pronoun or guess. ' +
    'Shot size: the first beat is wide (it shows the place); a line right after a parenthetical, or any beat with intensity 0.7 or more, is close; everything else is medium.';

const EXAMPLES = `
Example 1
Scene with line numbers:
3: INT. BUS STOP - NIGHT
5: TOM (50s) checks his watch and sighs.
7: RITA
8:     Last bus left ten minutes ago.
10: Tom freezes.
12: TOM
13:     (angry)
14:     You're joking!
Beats:
{"scene_number":1,"beats":[
{"id":"beat_01","line":5,"who":["TOM"],"action":"checks his watch and sighs","to_whom":[],"emotion":"tired","intensity":0.3,"shot_size":"wide","tag":"stated"},
{"id":"beat_02","line":8,"who":["RITA"],"action":"tells him the last bus has gone","to_whom":["TOM"],"emotion":"matter-of-fact","intensity":0.3,"shot_size":"medium","tag":"stated"},
{"id":"beat_03","line":10,"who":["TOM"],"action":"freezes","to_whom":[],"emotion":"shocked","intensity":0.8,"shot_size":"close","tag":"stated"},
{"id":"beat_04","line":14,"who":["TOM"],"action":"protests that she must be joking","to_whom":["RITA"],"emotion":"angry","intensity":0.7,"shot_size":"close","tag":"stated"}]}

Example 2
Scene with line numbers:
2: EXT. PARK - DAY
4: JUNO (8) chases a red kite across the grass.
6: She trips and laughs.
8: DAD (O.S.)
9:     Careful!
Beats:
{"scene_number":1,"beats":[
{"id":"beat_01","line":4,"who":["JUNO"],"action":"chases a red kite across the grass","to_whom":[],"emotion":"excited","intensity":0.5,"shot_size":"wide","tag":"stated"},
{"id":"beat_02","line":6,"who":["JUNO"],"action":"trips and laughs","to_whom":[],"emotion":"happy","intensity":0.5,"shot_size":"medium","tag":"inferred"},
{"id":"beat_03","line":9,"who":["DAD"],"action":"calls out to be careful","to_whom":["JUNO"],"emotion":"worried","intensity":0.5,"shot_size":"medium","tag":"stated"}]}
`;

const LINE_RULE = 'One beat per script line at most. Every dialogue speech is one beat, cited at its first dialogue line (not the character cue or the parenthetical). ' +
    'Every action line that shows a character doing something is one beat. Lines that only describe the place are not beats.';

export const PROMPT_VARIANTS = Object.freeze({
    v0: { label: 'instruction only', system: ROLE },
    v1: { label: '+ two examples', system: `${ROLE}\n${EXAMPLES}` },
    v2: { label: '+ one-beat-per-line rule', system: `${ROLE}\n${LINE_RULE}\n${EXAMPLES}` },
});
export const DEFAULT_VARIANT = 'v2';

/** Pass A's list as short text the model can use. */
function passAList(breakdown) {
    const chars = breakdown.characters.map(c => `${c.name}${c.description ? ` (${c.description})` : ''}`).join(', ') || 'none';
    const props = breakdown.props.map(p => p.name).join(', ') || 'none';
    return `Characters (Pass A): ${chars}\nProps (Pass A): ${props}`;
}

export function buildBeatsRequest(scene, breakdown, { variant = DEFAULT_VARIANT, model } = {}) {
    const v = PROMPT_VARIANTS[variant];
    if (!v)
        throw new Error(`Unknown prompt variant "${variant}" (use ${Object.keys(PROMPT_VARIANTS).join(', ')})`);
    return {
        ...(model ? { model } : {}),
        max_tokens: 8000,
        system: v.system,
        messages: [{ role: 'user', content: `Find the beats of scene ${scene.number}. Line numbers are at the start of each line.\n\n${passAList(breakdown)}\n\nScene with line numbers:\n${sceneToNumberedText(scene)}` }],
        output_config: { effort: 'medium', format: { type: 'json_schema', schema: BEATS_JSON_SCHEMA } },
    };
}

/**
 * Validate a Pass B answer. Accepts a Messages API response or the parsed JSON.
 * IDs are renumbered in line order and names upper-cased (harmless clean-up);
 * anything else wrong (intensity outside 0–1, empty who) throws.
 */
export function parseBeatsResponse(responseOrJson) {
    let data = responseOrJson;
    if (responseOrJson?.content) {
        const block = responseOrJson.content.find(b => b.type === 'text');
        if (!block)
            throw new Error('Pass B response had no text block');
        data = JSON.parse(block.text);
    }
    const beats = [...(data.beats ?? [])]
        .sort((a, b) => a.line - b.line)
        .map((b, i) => ({ ...b, id: `beat_${String(i + 1).padStart(2, '0')}`, who: (b.who ?? []).map(n => n.toUpperCase()), to_whom: (b.to_whom ?? []).map(n => n.toUpperCase()) }));
    return BeatListSchema.parse({ ...data, beats });
}

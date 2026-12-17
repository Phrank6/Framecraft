import { captureFov } from '../camera/lens.js';
import { ASPECTS } from '../schema/storyboard.schema.js';

/**
 * Beats → shots: one framed camera per beat.
 *
 * For each shot size we know the lens and how much of a person the frame
 * should hold (its height in meters). Owen's lens model gives the vertical
 * field of view, and from that the distance at which the frame is exactly
 * that tall:  distance = (frameHeight / 2) / tan(fov / 2).
 *
 * The camera stands that far in front of the characters (the side they face;
 * grey stand-ins face +Z) and looks level at the aim height.
 */
export const SHOT_SPECS = Object.freeze({
    wide: Object.freeze({ lens_mm: 24, frame_m: 3.2, aim: () => 1.0 }),
    medium: Object.freeze({ lens_mm: 35, frame_m: 1.1, aim: h => 0.75 * h }),
    close: Object.freeze({ lens_mm: 85, frame_m: 0.45, aim: h => 0.92 * h }),
});

const round2 = n => Math.round(n * 100) / 100 + 0; // + 0 turns -0 into 0
const avg = xs => xs.reduce((a, b) => a + b, 0) / xs.length;
const DEFAULT_HEIGHT = 1.75;

/** Camera distance (m) for a shot size: frame height / 2 over tan(half the vertical FOV). */
export function cameraDistance(shotSize, aspect = '16:9') {
    const spec = SHOT_SPECS[shotSize];
    const fovDeg = captureFov(spec.lens_mm, ASPECTS[aspect]);
    return (spec.frame_m / 2) / Math.tan(fovDeg * Math.PI / 360);
}

/** The characters a beat is about; all characters if none match; none if the scene has none. */
function subjects(characters, who) {
    const wanted = new Set(who.map(n => n.toUpperCase()));
    const hit = characters.filter(o => wanted.has(o.character.name.toUpperCase()));
    return hit.length ? hit : characters;
}

/** Unit vector (x, z) the subjects face. A yaw of 0 faces +Z; three.js turns +Z by yaw toward +X. Falls back to +Z. */
function facing(subjectObjs) {
    const v = subjectObjs.reduce(([x, z], o) => {
        const yaw = (o.transform.rotation_deg?.[1] ?? 0) * Math.PI / 180;
        return [x + Math.sin(yaw), z + Math.cos(yaw)];
    }, [0, 0]);
    const len = Math.hypot(v[0], v[1]);
    return len < 1e-6 ? [0, 1] : [v[0] / len, v[1] / len];
}

/** Script text for the panel. A sentence from the script ("She waves.") stays as written; a bare verb ("says …") gets its speaker. */
function scriptLine(beat) {
    const isSentence = /^[A-Z"'(]/.test(beat.action);
    const namesItself = beat.who.some(n => beat.action.toUpperCase().includes(n.toUpperCase()));
    const text = isSentence || namesItself ? beat.action : `${beat.who.join(' & ')} ${beat.action}`;
    return text.length > 140 ? `${text.slice(0, 139)}…` : text;
}

export function beatsToShots(doc, beatList, { aspect = '16:9', time = '12:00' } = {}) {
    const characters = doc.objects.filter(o => o.kind === 'character' && o.character);
    return beatList.beats.map((beat, i) => {
        const spec = SHOT_SPECS[beat.shot_size];
        const subj = subjects(characters, beat.who);
        const [x, y, z] = subj.length ? [0, 1, 2].map(k => avg(subj.map(o => o.transform.position[k]))) : [0, 0, 0];
        const height = subj.length ? avg(subj.map(o => o.character.height_m ?? DEFAULT_HEIGHT)) : DEFAULT_HEIGHT;
        const aimY = y + spec.aim(height);
        const d = cameraDistance(beat.shot_size, aspect);
        const [fx, fz] = facing(subj);
        return {
            id: `shot_${String(i + 1).padStart(2, '0')}`,
            number: i + 1,
            lens_mm: spec.lens_mm,
            aspect,
            time,
            light_note: '',
            script_line: scriptLine(beat),
            description: `${beat.shot_size} on ${beat.who.join(' & ')} (line ${beat.line})`,
            camera: {
                position: [round2(x + fx * d), round2(aimY), round2(z + fz * d)],
                target: [round2(x), round2(aimY), round2(z)],
            },
        };
    });
}

/**
 * Characters that act in the beats but are not in this scene's breakdown
 * (e.g. MAYA in scene 2, who never speaks there and has no "(20s)" intro).
 * Adds them as "inferred" so the layout gets a stand-in the camera can frame.
 * Returns a new breakdown; the input is not changed.
 */
export function addMissingCast(breakdown, beatList) {
    const have = new Set(breakdown.characters.map(c => c.name.toUpperCase()));
    const extra = [];
    for (const name of beatList.beats.flatMap(b => b.who)) {
        const key = name.toUpperCase();
        if (!have.has(key)) {
            have.add(key);
            extra.push({ name: key, tag: 'inferred', line: null, description: '' });
        }
    }
    return { ...breakdown, characters: [...breakdown.characters, ...extra] };
}

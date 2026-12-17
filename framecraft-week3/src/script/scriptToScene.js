import { breakdownToStoryboard, timeForScene } from './toStoryboard.js';
import { beatsOffline } from './beats.js';
import { beatsToShots, addMissingCast } from './shotsFromBeats.js';

/**
 * The script-to-scene steps for one scene, shared by scripts/script-to-scene.mjs
 * and the editor's "Build scenes" button so both give the same result:
 * beats → add characters the layout is missing → starter layout → one shot per beat.
 * A scene with no beats (no characters) keeps the starter wide shot.
 */
export function buildBeatScene({ projectTitle, scene, breakdown, cast = [] }) {
    const beats = beatsOffline(scene, breakdown, { cast });
    const doc = breakdownToStoryboard({ projectTitle, scene, breakdown: addMissingCast(breakdown, beats) });
    if (beats.beats.length)
        doc.shots = beatsToShots(doc, beats, { time: timeForScene(scene.time_of_day) });
    return { doc, beats };
}

/** Everyone named anywhere in the script, so a character who only acts in a later scene is still recognised there. */
export function scriptCast(scenes, breakdowns) {
    return [...new Set(scenes.flatMap((s, i) => [...s.speakers, ...breakdowns[i].characters.map(c => c.name)]))];
}

// Shared by John's scripts: read a Fountain file into scenes + Pass A breakdowns + whole-script cast.
import { readFileSync, existsSync } from 'node:fs';
import { parseFountain, toSceneList } from '../../src/script/fountain.js';
import { extractOffline } from '../../src/script/extract.js';

export function loadScript(file) {
    if (!existsSync(file))
        throw new Error(`No such script: ${file}`);
    const list = toSceneList(parseFountain(readFileSync(file, 'utf8')));
    const breakdowns = list.scenes.map(scene => extractOffline(scene));
    const cast = [...new Set(list.scenes.flatMap((s, i) => [...s.speakers, ...breakdowns[i].characters.map(c => c.name)]))];
    return { ...list, breakdowns, cast };
}

/** `--name value` from argv, or the fallback. */
export function flag(args, name, fallback) {
    const i = args.indexOf(`--${name}`);
    return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : fallback;
}

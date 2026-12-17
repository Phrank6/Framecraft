/**
 * Score predicted beats against a hand-made answer key, with numbers instead
 * of impressions. Beats are matched by script line.
 *
 *   precision = matched / predicted  (how many found beats are real)
 *   recall    = matched / key        (how many real beats were found)
 *   f1        = harmonic mean of the two
 * On matched lines it also reports how often `who` (same set of names) and
 * `shot_size` agree, and the mean absolute intensity difference.
 */
export function scoreBeats(predicted, key) {
    const keyByLine = new Map(key.beats.map(b => [b.line, b]));
    const predLines = [...new Set(predicted.beats.map(b => b.line))];
    const matched = predLines.filter(l => keyByLine.has(l));
    const predByLine = new Map(predicted.beats.map(b => [b.line, b]));
    const norm = names => [...new Set(names.map(n => n.toUpperCase()))].sort().join('|');
    const sameSet = (a, b) => norm(a) === norm(b);
    const pairs = matched.map(l => [predByLine.get(l), keyByLine.get(l)]);
    const share = f => (pairs.length ? round(pairs.filter(f).length / pairs.length) : 0);
    const precision = predLines.length ? matched.length / predLines.length : 0;
    const recall = key.beats.length ? matched.length / key.beats.length : 0;
    return {
        key_beats: key.beats.length,
        predicted_beats: predLines.length,
        matched: matched.length,
        precision: round(precision),
        recall: round(recall),
        f1: round(precision + recall ? (2 * precision * recall) / (precision + recall) : 0),
        who_agreement: share(([p, k]) => sameSet(p.who, k.who)),
        shot_size_agreement: share(([p, k]) => p.shot_size === k.shot_size),
        intensity_mae: pairs.length ? round(pairs.reduce((s, [p, k]) => s + Math.abs(p.intensity - k.intensity), 0) / pairs.length) : null,
        missed_lines: key.beats.map(b => b.line).filter(l => !predLines.includes(l)),
        extra_lines: predLines.filter(l => !keyByLine.has(l)),
        disagreements: pairs.filter(([p, k]) => !sameSet(p.who, k.who) || p.shot_size !== k.shot_size)
            .map(([p, k]) => ({ line: k.line, who: [p.who.join('+'), k.who.join('+')], shot_size: [p.shot_size, k.shot_size] })),
    };
}

const round = n => Math.round(n * 1000) / 1000;

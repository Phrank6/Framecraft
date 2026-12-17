# Pass B (beats prompt) change log

Goal (Week 1, T1.2): a prompt that finds at least 4 of the 5 hand-labelled beats (now 6, `samples/cafe.beats.json`).
Method: change **one** thing per variant, run it, score it against the answer key, and write the result here.

- Prompt: `src/script/beatsPrompt.js` (`PROMPT_VARIANTS`)
- Score: `src/script/scoreBeats.js` (match by script line; precision, recall, who and shot-size agreement)
- Run (costs about $0.03 a run; key only in `.env`): `node --env-file=.env scripts/eval-beats.mjs --variant v0 --runs 3`
- Answers are saved under `out/passb/` (not committed) so a wrong beat can be shown to William.

| Variant | One change from the previous | Why we tried it |
|---|---|---|
| v0 | role, beat definition, tag and shot-size rules | baseline: instructions only |
| v1 | + two worked examples (bus stop, park; not the café) | few-shot: show the output shape and the level of detail |
| v2 | + "one beat per script line, cite the first dialogue line" | stop beats on character cues/parentheticals and merged lines |

## Results

| variant | change | run | matched | precision | recall | who | shot size | intensity MAE | missed | extra |
|---|---|---|---|---|---|---|---|---|---|---|
| rules | `beatsOffline` (no AI), for comparison | 1 | 6/6 | 1 | 1 | 1 | 1 | 0.033 | - | - |
| v0 | instruction only | | *not run yet* | | | | | | | |
| v1 | + two examples | | *not run yet* | | | | | | | |
| v2 | + one-beat-per-line rule | | *not run yet* | | | | | | | |

Paste the rows `eval-beats.mjs` prints. With 3 runs per variant, compare the averages, not single runs.

## One beat the model got wrong, and the change that fixed it (for William)

*Fill in after the runs: the line, what the model said, what the key says, which variant fixed it.*

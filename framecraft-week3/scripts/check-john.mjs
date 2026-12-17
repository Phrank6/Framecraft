import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';


const q = JSON.parse(readFileSync('samples/maya.questions.json', 'utf8'));
const okQuestions = Array.isArray(q.questions) && q.questions.length >= 1 && q.questions.length <= 6 &&
  q.questions.every(x => x.field && x.text && x.why && Array.isArray(x.options) && x.options.length >= 3 && x.options.length <= 4);
console.log(okQuestions ? 'PASS  sample questions have the right shape' : 'FAIL  check samples/maya.questions.json');


const rows = readFileSync('samples/cafe.beats.csv', 'utf8').trim().split('\n');
const header = 'who,action,to_whom,emotion,intensity,line_number';
const okBeats = rows[0] === header && rows.length >= 6 &&
  rows.slice(1).every(r => { const v = Number(r.split(',')[4]); return v >= 0 && v <= 1; });
console.log(okBeats ? `PASS  ${rows.length - 1} beats labelled` : 'FAIL  check samples/cafe.beats.csv');


const ignored = execSync('git check-ignore .env || true').toString().trim();
console.log(ignored === '.env' ? 'PASS  .env is ignored by git' : 'FAIL  add .env to .gitignore');

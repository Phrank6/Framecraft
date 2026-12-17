// Week 2: first API call from code. Sends one prompt, prints a JSON answer.
// Run: node --env-file=.env scripts/first-call.mjs   (.env holds ANTHROPIC_API_KEY=..., never committed)
import { callClaude, responseJSON } from './lib/claude.mjs';

const schema = {
    type: 'object',
    additionalProperties: false,
    required: ['character', 'mood', 'one_line_description'],
    properties: {
        character: { type: 'string' },
        mood: { type: 'string', enum: ['calm', 'happy', 'sad', 'tense', 'surprised'] },
        one_line_description: { type: 'string' },
    },
};

const response = await callClaude({
    max_tokens: 1000,
    output_config: { effort: 'low', format: { type: 'json_schema', schema } },
    messages: [{ role: 'user', content: 'Script line: "MAYA (20s), ochre jumper, enters and takes the chair by the window." Describe Maya.' }],
});
console.log(JSON.stringify(responseJSON(response), null, 2));

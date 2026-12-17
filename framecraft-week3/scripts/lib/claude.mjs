/**
 * One place where John's Node scripts call Claude (never imported by the browser).
 * The official SDK reads the key from ANTHROPIC_API_KEY (put it only in
 * framecraft-week3/.env and run with `node --env-file=.env ...`), or from an
 * `ant auth login` profile.
 *
 * Requests are built by pure functions in src/script/* (testable offline);
 * this file only sends them. Server-side fallbacks are on: if the model
 * declines for a safety reason, the API retries on a fallback model.
 */
import Anthropic from '@anthropic-ai/sdk';

export const MODEL = process.env.FRAMECRAFT_MODEL ?? 'claude-opus-5-5';

export async function callClaude(request, { client = new Anthropic() } = {}) {
    const response = await client.beta.messages.create({
        ...request,
        model: request.model ?? MODEL,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
    });
    if (response.stop_reason === 'refusal')
        throw new Error(`Claude declined (${response.stop_details?.category ?? 'no category'}): ${response.stop_details?.explanation ?? ''}`);
    if (response.stop_reason === 'max_tokens')
        throw new Error('Claude ran out of max_tokens before finishing the JSON; raise max_tokens');
    return response;
}

/** The JSON text block of a structured-output response, parsed. */
export function responseJSON(response) {
    const block = response?.content?.find(b => b.type === 'text');
    if (!block)
        throw new Error('Claude response had no text block');
    return JSON.parse(block.text);
}

/**
 * Model providers behind one interface. The provider is chosen by environment
 * variables, so switching vendors needs no app release.
 */

export interface CompletionRequest {
  system: string;
  prompt: string;
  maxTokens: number;
}

export interface CompletionResult {
  text: string;
  model: string;
  inputTokens: number | null;
  outputTokens: number | null;
}

export interface Provider {
  complete(request: CompletionRequest): Promise<CompletionResult>;
}

export class ProviderError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}

type Fetch = typeof fetch;

export function anthropicProvider(apiKey: string, model: string, fetchImpl: Fetch = fetch): Provider {
  return {
    async complete({ system, prompt, maxTokens }) {
      const res = await fetchImpl('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({ model, system, max_tokens: maxTokens, messages: [{ role: 'user', content: prompt }] }),
      });
      if (!res.ok) throw new ProviderError(`Anthropic returned ${res.status}`, res.status);
      const body = await res.json();
      const text = (body.content ?? [])
        .filter((b: { type: string }) => b.type === 'text')
        .map((b: { text: string }) => b.text)
        .join('');
      return {
        text,
        model: body.model ?? model,
        inputTokens: body.usage?.input_tokens ?? null,
        outputTokens: body.usage?.output_tokens ?? null,
      };
    },
  };
}

/** Any OpenAI-compatible Chat Completions endpoint (OpenAI, Azure, OpenRouter, Groq, a local server). */
export function openAiCompatibleProvider(apiKey: string, model: string, baseUrl: string, fetchImpl: Fetch = fetch): Provider {
  return {
    async complete({ system, prompt, maxTokens }) {
      const res = await fetchImpl(`${baseUrl.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          model,
          max_tokens: maxTokens,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: prompt },
          ],
        }),
      });
      if (!res.ok) throw new ProviderError(`Provider returned ${res.status}`, res.status);
      const body = await res.json();
      return {
        text: body.choices?.[0]?.message?.content ?? '',
        model: body.model ?? model,
        inputTokens: body.usage?.prompt_tokens ?? null,
        outputTokens: body.usage?.completion_tokens ?? null,
      };
    },
  };
}

export function providerFromEnv(env: (key: string) => string | undefined): Provider {
  const kind = env('AI_PROVIDER') ?? 'anthropic';
  if (kind === 'anthropic') {
    const key = env('ANTHROPIC_API_KEY');
    if (!key) throw new Error('ANTHROPIC_API_KEY is not set');
    return anthropicProvider(key, env('ANTHROPIC_MODEL') ?? 'claude-haiku-5-5');
  }
  if (kind === 'openai') {
    const key = env('OPENAI_API_KEY');
    const model = env('OPENAI_MODEL');
    if (!key || !model) throw new Error('OPENAI_API_KEY and OPENAI_MODEL must be set');
    return openAiCompatibleProvider(key, model, env('OPENAI_BASE_URL') ?? 'https://api.openai.com/v1');
  }
  throw new Error(`Unknown AI_PROVIDER "${kind}"`);
}

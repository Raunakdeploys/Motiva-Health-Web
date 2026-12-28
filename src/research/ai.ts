import { z } from 'zod';
import {
  extractJsonFromText,
  isGeminiConfigured,
  getActiveModelName,
  runGeminiInteraction,
} from './geminiClient.ts';

const hasGatewayKey = Boolean(process.env.AI_GATEWAY_API_KEY);
export const researchAiProvider = isGeminiConfigured()
  ? `Google Gemini (${getActiveModelName()})`
  : hasGatewayKey
  ? 'Vercel AI Gateway'
  : 'Deterministic literature retrieval (no AI key configured)';

export function isResearchAiAvailable(): boolean {
  return isGeminiConfigured() || hasGatewayKey;
}

/** Structured JSON generation via Gemini Interactions API (default free-tier gemini-helium). */
export async function generateJson<T>(
  schema: z.ZodType<T>,
  prompt: string,
  timeoutMs = 90_000
): Promise<T> {
  if (isGeminiConfigured()) {
    const jsonSchema = z.toJSONSchema(schema);
    const { text } = await runGeminiInteraction({
      input: prompt,
      responseFormat: jsonSchema,
      generationConfig: { temperature: 0.1 },
      timeoutMs,
    });
    return schema.parse(extractJsonFromText(text));
  }

  if (hasGatewayKey) {
    const { generateText, Output } = await import('ai');
    const { gateway } = await import('@ai-sdk/gateway');
    const result = await generateText({
      model: gateway('google/gemini-2.5-flash'),
      prompt,
      output: Output.object({ schema }),
      temperature: 0.1,
      abortSignal: AbortSignal.timeout(timeoutMs),
    });
    return result.output as T;
  }

  throw new Error('GEMINI_API_KEY is not configured on the server.');
}

export interface WebHit {
  url: string;
  title: string;
}

/**
 * Live web discovery via Gemini Interactions API Google Search grounding.
 * Only URLs/titles are returned — content is fetched and verified separately.
 */
export async function webSearch(
  objective: string,
  queries: string[],
  domains: string[]
): Promise<WebHit[]> {
  if (!isGeminiConfigured() && !hasGatewayKey) {
    return [];
  }

  if (isGeminiConfigured()) {
    const { raw, text } = await runGeminiInteraction({
      input: `${objective}\nSearch queries: ${queries.join('; ')}\nPrefer: ${domains.join(', ')}. List the most relevant peer-reviewed papers, systematic reviews, meta-analyses, and WHO documents with their URLs.`,
      tools: [{ type: 'google_search' }],
      timeoutMs: 45_000,
    });

    const hits: WebHit[] = [];
    const seen = new Set<string>();
    const addHit = (url: string, title = '') => {
      if (!url || !/^https?:\/\//i.test(url) || seen.has(url)) return;
      seen.add(url);
      hits.push({ url, title });
    };

    // Inspect Google Search grounding annotations/outputs if present
    const outputs = Array.isArray(raw?.outputs) ? raw.outputs : [];
    for (const out of outputs) {
      if (Array.isArray(out?.annotations)) {
        for (const ann of out.annotations) {
          if (ann?.url) addHit(ann.url, ann.title || '');
        }
      }
      if (Array.isArray(out?.result)) {
        for (const item of out.result) {
          if (item?.url) addHit(item.url, item.title || '');
        }
      }
    }

    // Fallback: extract explicit HTTPS URLs from returned text
    const urlMatches = text.match(/https?:\/\/[^\s)>"'\]]+/g) || [];
    for (const url of urlMatches) {
      addHit(url.replace(/[.,;]+$/, ''), '');
      if (hits.length >= 10) break;
    }

    return hits.slice(0, 10);
  }

  // Optional Vercel AI Gateway fallback
  const { generateText } = await import('ai');
  const { gateway } = await import('@ai-sdk/gateway');
  const result = await generateText({
    model: gateway('google/gemini-2.5-flash'),
    tools: {
      search: gateway.tools.parallelSearch({
        mode: 'basic',
        maxResults: 10,
        sourcePolicy: { includeDomains: domains },
      }),
    },
    toolChoice: { type: 'tool', toolName: 'search' },
    prompt: `${objective}\nSearch queries: ${queries.join('; ')}`,
    abortSignal: AbortSignal.timeout(60_000),
  });
  const outputs = result.steps
    .flatMap((s) => s.content)
    .filter((c: any) => c.type === 'tool-result')
    .map((c: any) => c.output);
  return outputs.flatMap((o: any) =>
    (o?.results || []).map((r: any) => ({ url: r.url, title: r.title || '' }))
  );
}

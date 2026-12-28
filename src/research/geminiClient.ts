import { GoogleGenAI } from '@google/genai';

const DEFAULT_MODEL = process.env.GEMINI_MODEL || 'gemini-helium';

export function getGeminiApiKey(): string {
  return (
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_API_KEY ||
    process.env.GOOGLE_GENAI_API_KEY ||
    ''
  );
}

export function isGeminiConfigured(): boolean {
  return Boolean(getGeminiApiKey());
}

export function getActiveModelName(): string {
  return DEFAULT_MODEL;
}

let cachedClient: GoogleGenAI | null = null;
let cachedKey = '';

export function getGeminiClient(): GoogleGenAI | null {
  const apiKey = getGeminiApiKey();
  if (!apiKey) return null;
  if (!cachedClient || cachedKey !== apiKey) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    cachedKey = apiKey;
  }
  return cachedClient;
}

/**
 * Extracts text from a Gemini Interactions API response safely.
 */
export function extractInteractionText(interaction: any): string {
  if (!interaction) return '';
  if (typeof interaction.output_text === 'string' && interaction.output_text.trim()) {
    return interaction.output_text.trim();
  }
  const outputs = Array.isArray(interaction.outputs) ? interaction.outputs : [];
  const texts: string[] = [];
  for (const out of outputs) {
    if (out?.type === 'text' && typeof out.text === 'string') {
      texts.push(out.text);
    } else if (typeof out?.text === 'string') {
      texts.push(out.text);
    }
  }
  return texts.join('\n').trim();
}

/**
 * Strips optional markdown code fences and parses JSON safely.
 */
export function extractJsonFromText<T = any>(raw: string): T {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    throw new Error('Empty JSON response from AI model.');
  }

  // Direct parse first
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    // Strip ```json ... ``` fences
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced?.[1]) {
      return JSON.parse(fenced[1].trim()) as T;
    }
    // Extract first balanced JSON object or array
    const firstObj = trimmed.indexOf('{');
    const firstArr = trimmed.indexOf('[');
    const start =
      firstObj === -1
        ? firstArr
        : firstArr === -1
        ? firstObj
        : Math.min(firstObj, firstArr);
    if (start !== -1) {
      const openChar = trimmed[start];
      const closeChar = openChar === '{' ? '}' : ']';
      const end = trimmed.lastIndexOf(closeChar);
      if (end > start) {
        return JSON.parse(trimmed.slice(start, end + 1)) as T;
      }
    }
    throw new Error('Could not parse structured JSON from AI response.');
  }
}

export async function runGeminiInteraction(options: {
  input: any;
  model?: string;
  systemInstruction?: string;
  responseFormat?: any;
  tools?: any[];
  generationConfig?: Record<string, any>;
  timeoutMs?: number;
}): Promise<{ text: string; raw: any }> {
  const client = getGeminiClient();
  if (!client) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(
    () => controller.abort(),
    options.timeoutMs ?? 60_000
  );

  try {
    const payload: any = {
      model: options.model || DEFAULT_MODEL,
      input: options.input,
      store: false,
    };
    if (options.systemInstruction) {
      payload.system_instruction = options.systemInstruction;
    }
    if (options.responseFormat) {
      payload.response_format = options.responseFormat;
    }
    if (options.tools?.length) {
      payload.tools = options.tools;
    }
    if (options.generationConfig) {
      payload.generation_config = options.generationConfig;
    }

    const interaction = await client.interactions.create(payload);
    return {
      text: extractInteractionText(interaction),
      raw: interaction,
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

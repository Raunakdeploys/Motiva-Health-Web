import { GoogleGenAI } from "@google/genai";
const DEFAULT_MODEL = process.env.GEMINI_MODEL || "gemini-helium";
function getGeminiApiKey() {
  return process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || process.env.GOOGLE_GENAI_API_KEY || "";
}
function isGeminiConfigured() {
  return Boolean(getGeminiApiKey());
}
function getActiveModelName() {
  return DEFAULT_MODEL;
}
let cachedClient = null;
let cachedKey = "";
function getGeminiClient() {
  const apiKey = getGeminiApiKey();
  if (!apiKey) return null;
  if (!cachedClient || cachedKey !== apiKey) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } }
    });
    cachedKey = apiKey;
  }
  return cachedClient;
}
function extractInteractionText(interaction) {
  if (!interaction) return "";
  if (typeof interaction.output_text === "string" && interaction.output_text.trim()) {
    return interaction.output_text.trim();
  }
  const outputs = Array.isArray(interaction.outputs) ? interaction.outputs : [];
  const texts = [];
  for (const out of outputs) {
    if (out?.type === "text" && typeof out.text === "string") {
      texts.push(out.text);
    } else if (typeof out?.text === "string") {
      texts.push(out.text);
    }
  }
  return texts.join("\n").trim();
}
function extractJsonFromText(raw) {
  const trimmed = (raw || "").trim();
  if (!trimmed) {
    throw new Error("Empty JSON response from AI model.");
  }
  try {
    return JSON.parse(trimmed);
  } catch {
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced?.[1]) {
      return JSON.parse(fenced[1].trim());
    }
    const firstObj = trimmed.indexOf("{");
    const firstArr = trimmed.indexOf("[");
    const start = firstObj === -1 ? firstArr : firstArr === -1 ? firstObj : Math.min(firstObj, firstArr);
    if (start !== -1) {
      const openChar = trimmed[start];
      const closeChar = openChar === "{" ? "}" : "]";
      const end = trimmed.lastIndexOf(closeChar);
      if (end > start) {
        return JSON.parse(trimmed.slice(start, end + 1));
      }
    }
    throw new Error("Could not parse structured JSON from AI response.");
  }
}
async function runGeminiInteraction(options) {
  const client = getGeminiClient();
  if (!client) {
    throw new Error("GEMINI_API_KEY is not configured on the server.");
  }
  const controller = new AbortController();
  const timeoutId = setTimeout(
    () => controller.abort(),
    options.timeoutMs ?? 6e4
  );
  try {
    const payload = {
      model: options.model || DEFAULT_MODEL,
      input: options.input,
      store: false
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
      raw: interaction
    };
  } finally {
    clearTimeout(timeoutId);
  }
}
export {
  extractInteractionText,
  extractJsonFromText,
  getActiveModelName,
  getGeminiApiKey,
  getGeminiClient,
  isGeminiConfigured,
  runGeminiInteraction
};

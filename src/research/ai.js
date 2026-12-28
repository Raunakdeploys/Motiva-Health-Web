import { z } from "zod";
import {
  extractJsonFromText,
  isGeminiConfigured,
  getActiveModelName,
  runGeminiInteraction
} from "./geminiClient.js";
const hasGatewayKey = Boolean(process.env.AI_GATEWAY_API_KEY);
const researchAiProvider = isGeminiConfigured() ? `Google Gemini (${getActiveModelName()})` : hasGatewayKey ? "Vercel AI Gateway" : "Deterministic literature retrieval (no AI key configured)";
function isResearchAiAvailable() {
  return isGeminiConfigured() || hasGatewayKey;
}
async function generateJson(schema, prompt, timeoutMs = 9e4) {
  if (isGeminiConfigured()) {
    const jsonSchema = z.toJSONSchema(schema);
    const { text } = await runGeminiInteraction({
      input: prompt,
      responseFormat: jsonSchema,
      generationConfig: { temperature: 0.1 },
      timeoutMs
    });
    return schema.parse(extractJsonFromText(text));
  }
  if (hasGatewayKey) {
    const { generateText, Output } = await import("ai");
    const { gateway } = await import("@ai-sdk/gateway");
    const result = await generateText({
      model: gateway("google/gemini-2.5-flash"),
      prompt,
      output: Output.object({ schema }),
      temperature: 0.1,
      abortSignal: AbortSignal.timeout(timeoutMs)
    });
    return result.output;
  }
  throw new Error("GEMINI_API_KEY is not configured on the server.");
}
async function webSearch(objective, queries, domains) {
  if (!isGeminiConfigured() && !hasGatewayKey) {
    return [];
  }
  if (isGeminiConfigured()) {
    const { raw, text } = await runGeminiInteraction({
      input: `${objective}
Search queries: ${queries.join("; ")}
Prefer: ${domains.join(", ")}. List the most relevant peer-reviewed papers, systematic reviews, meta-analyses, and WHO documents with their URLs.`,
      tools: [{ type: "google_search" }],
      timeoutMs: 45e3
    });
    const hits = [];
    const seen = /* @__PURE__ */ new Set();
    const addHit = (url, title = "") => {
      if (!url || !/^https?:\/\//i.test(url) || seen.has(url)) return;
      seen.add(url);
      hits.push({ url, title });
    };
    const outputs2 = Array.isArray(raw?.outputs) ? raw.outputs : [];
    for (const out of outputs2) {
      if (Array.isArray(out?.annotations)) {
        for (const ann of out.annotations) {
          if (ann?.url) addHit(ann.url, ann.title || "");
        }
      }
      if (Array.isArray(out?.result)) {
        for (const item of out.result) {
          if (item?.url) addHit(item.url, item.title || "");
        }
      }
    }
    const urlMatches = text.match(/https?:\/\/[^\s)>"'\]]+/g) || [];
    for (const url of urlMatches) {
      addHit(url.replace(/[.,;]+$/, ""), "");
      if (hits.length >= 10) break;
    }
    return hits.slice(0, 10);
  }
  const { generateText } = await import("ai");
  const { gateway } = await import("@ai-sdk/gateway");
  const result = await generateText({
    model: gateway("google/gemini-2.5-flash"),
    tools: {
      search: gateway.tools.parallelSearch({
        mode: "basic",
        maxResults: 10,
        sourcePolicy: { includeDomains: domains }
      })
    },
    toolChoice: { type: "tool", toolName: "search" },
    prompt: `${objective}
Search queries: ${queries.join("; ")}`,
    abortSignal: AbortSignal.timeout(6e4)
  });
  const outputs = result.steps.flatMap((s) => s.content).filter((c) => c.type === "tool-result").map((c) => c.output);
  return outputs.flatMap(
    (o) => (o?.results || []).map((r) => ({ url: r.url, title: r.title || "" }))
  );
}
export {
  generateJson,
  isResearchAiAvailable,
  researchAiProvider,
  webSearch
};

import {
  experimental_generateVideo,
  generateImage,
  generateText,
  Output
} from "ai";
import { gateway } from "@ai-sdk/gateway";
const AI_MODELS = {
  text: "google/gemini-2.5-flash",
  image: "google/gemini-2.5-flash-image",
  imageEdit: "google/gemini-2.5-flash-image",
  video: "google/veo-2.0-generate-001"
};
function normalizeModel(model, hasImageInput = false) {
  if (hasImageInput) return AI_MODELS.imageEdit;
  if (!model) return AI_MODELS.text;
  return model.includes("/") ? model : `google/${model}`;
}
function getParts(contents) {
  const blocks = Array.isArray(contents) ? contents : contents ? [contents] : [];
  return blocks.flatMap(
    (block) => typeof block === "string" ? [{ text: block }] : Array.isArray(block.parts) ? block.parts : []
  );
}
function toDataUrl(data, mediaType) {
  const base64 = data.replace(/^data:[^;]+;base64,/, "");
  return `data:${mediaType};base64,${base64}`;
}
async function generateGatewayContent(request, timeoutMs = 45e3) {
  const parts = getParts(request.contents);
  const text = parts.map((part) => part.text).filter(Boolean).join("\n");
  const imageParts = parts.filter((part) => part.inlineData?.mimeType?.startsWith("image/"));
  const hasImageInput = imageParts.length > 0;
  if (request.config?.imageConfig && !hasImageInput) {
    const { image } = await generateImage({
      model: gateway.imageModel(AI_MODELS.image),
      prompt: text,
      aspectRatio: request.config.imageConfig.aspectRatio || "1:1",
      abortSignal: AbortSignal.timeout(timeoutMs)
    });
    return {
      text: "",
      candidates: [{ content: { parts: [{ inlineData: { data: image.base64, mimeType: image.mediaType } }] } }]
    };
  }
  const content = [];
  for (const part of parts) {
    if (part.text) {
      content.push({ type: "text", text: part.text });
    } else if (part.inlineData?.data && part.inlineData.mimeType) {
      content.push({
        type: "file",
        data: Buffer.from(part.inlineData.data, "base64"),
        mediaType: part.inlineData.mimeType
      });
    }
  }
  const schemaInstruction = request.config?.responseSchema ? `

Return JSON matching this schema exactly:
${JSON.stringify(request.config.responseSchema)}` : "";
  if (schemaInstruction && content[0]?.type === "text") {
    content[0] = { ...content[0], text: `${content[0].text}${schemaInstruction}` };
  }
  const result = await generateText({
    model: gateway(normalizeModel(request.model, hasImageInput)),
    messages: [{ role: "user", content }],
    ...request.config?.responseMimeType === "application/json" ? { output: Output.json() } : {},
    abortSignal: AbortSignal.timeout(timeoutMs),
    maxOutputTokens: 8e3
  });
  const generatedImages = result.files.filter((file) => file.mediaType.startsWith("image/")).map((file) => ({ inlineData: { data: file.base64.replace(/^data:[^;]+;base64,/, ""), mimeType: file.mediaType } }));
  const responseText = result.output === void 0 ? result.text : JSON.stringify(result.output);
  return {
    text: responseText,
    candidates: [{ content: { parts: generatedImages }, groundingMetadata: { groundingChunks: [] } }]
  };
}
async function generateGatewayVideo(prompt, options = {}, timeoutMs = 9e4) {
  const image = options.imageBase64?.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, "");
  const { video } = await experimental_generateVideo({
    model: gateway.videoModel(AI_MODELS.video),
    prompt: image ? { image: Buffer.from(image, "base64"), text: prompt } : prompt,
    aspectRatio: options.aspectRatio === "16:9" ? "16:9" : "9:16",
    duration: 6,
    poll: { timeoutMs },
    abortSignal: AbortSignal.timeout(timeoutMs + 5e3)
  });
  return { data: video.base64.replace(/^data:[^;]+;base64,/, ""), mediaType: "video/mp4" };
}
const gatewayClient = {
  models: {
    generateContent: generateGatewayContent,
    generateVideos: async (request) => {
      const image = request.image?.imageBytes;
      const generated = await generateGatewayVideo(request.prompt || "Clinical research animation", {
        imageBase64: typeof image === "string" ? image : void 0,
        mimeType: request.image?.mimeType,
        aspectRatio: request.config?.aspectRatio
      });
      return {
        done: true,
        response: {
          generatedVideos: [{ video: { uri: toDataUrl(generated.data, generated.mediaType) } }]
        }
      };
    }
  },
  operations: {
    getVideosOperation: async ({ operation }) => operation
  }
};
export {
  AI_MODELS,
  gatewayClient,
  generateGatewayContent,
  generateGatewayVideo
};

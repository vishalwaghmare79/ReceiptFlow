import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogle } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { LanguageModel } from "ai";
import type { Settings } from "./settings.js";

type AiSettings = Pick<Settings, "AI_PROVIDER" | "AI_MODEL" | "AI_API_KEY" | "AI_BASE_URL">;

/**
 * The only place that knows which AI service is used. The rest of the worker treats them all the same.
 * Returns null when no key is set.
 */
export const createModel = (settings: AiSettings): LanguageModel | null => {
  const { AI_PROVIDER: provider, AI_MODEL: model, AI_API_KEY: apiKey } = settings;
  // Every service has its own usual address, which is used unless another one is set.
  const baseURL = settings.AI_BASE_URL || undefined;

  // A model on your own computer usually needs no key.
  if (provider === "compatible") {
    if (!baseURL) return null;
    return createOpenAICompatible({
      name: "compatible",
      baseURL,
      apiKey: apiKey || undefined,
      supportsStructuredOutputs: true,
    })(model);
  }
  if (!apiKey) return null;

  switch (provider) {
    case "google":
      return createGoogle({ apiKey, baseURL })(model);
    case "anthropic":
      return createAnthropic({ apiKey, baseURL })(model);
    case "openai":
      return createOpenAI({ apiKey, baseURL })(model);
  }
};

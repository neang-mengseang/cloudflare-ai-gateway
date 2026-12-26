/**
 * Short names clients can use instead of full model IDs. Edit freely.
 * Any full ID also works: "@cf/..." (Workers AI) or "provider/model" (via AI Gateway).
 */
export const MODEL_ALIASES: Record<string, string> = {
  fast: "@cf/zai-org/glm-4.7-flash",
  smart: "@cf/openai/gpt-oss-120b",
  gemma: "@cf/google/gemma-4-26b-a4b-it",
  embed: "@cf/baai/bge-m3",
};

/** Listed by /v1/models in addition to the aliases. These need Unified Billing or a stored key. */
export const EXTERNAL_MODELS = [
  "openai/gpt-5.5",
  "anthropic/claude-haiku-5.5",
  "google/gemini-2.5-flash",
];

export const resolveModel = (model: string) =>
  Object.hasOwn(MODEL_ALIASES, model) ? MODEL_ALIASES[model] : model;

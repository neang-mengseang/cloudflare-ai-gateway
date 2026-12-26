/**
 * Live model list, read from Cloudflare's public model catalog. That page is documentation,
 * not an API: if it changes or is unreachable, the built-in list is used instead.
 */
import { EXTERNAL_MODELS, MODEL_ALIASES } from "./config";

export const CATALOG_URL = "https://developers.cloudflare.com/ai/models/index.md";
const CACHE_SECONDS = 60;

export type CatalogModel = {
  id: string;
  task: "chat" | "embedding";
  /** False for models this gateway cannot call. */
  supported: boolean;
};

/** Models documented as accepting only the Responses API, which the gateway does not expose. */
const RESPONSES_ONLY = new Set(["openai/gpt-5.5-pro"]);

// One card: ...<h3>name</h3>AuthorTask description](https://developers.cloudflare.com/ai/models/<id>/)
const CARD = /<h3>[^<]*<\/h3>([^\n]*?)\]\(https:\/\/developers\.cloudflare\.com\/ai\/models\/([^)\s]+?)\/\)/g;
// The card's task label comes first; descriptions may mention other tasks later.
const TASK =
  /Text Generation|Text Embeddings|Multimodal Embeddings|Text Classification|Text-to-[A-Z]\w+|Image-to-[A-Z]\w+|Image Generation|Video Generation|Music Generation|Automatic Speech Recognition|Translation|Summarization|Object Detection|Image Classification|Voice Activity Detection|Audio/;
export function parseCatalog(markdown: string): CatalogModel[] {
  const models = new Map<string, CatalogModel>();
  for (const [, text, id] of markdown.matchAll(CARD)) {
    const task = TASK.exec(text)?.[0];
    if ((task !== "Text Generation" && task !== "Text Embeddings") || !/^[@a-z0-9._/-]+$/i.test(id)) continue;
    models.set(id, { id, task: task === "Text Embeddings" ? "embedding" : "chat", supported: !RESPONSES_ONLY.has(id) });
  }
  return [...models.values()].sort((a, b) => a.id.localeCompare(b.id));
}

const BUILT_IN: CatalogModel[] = [...Object.values(MODEL_ALIASES), ...EXTERNAL_MODELS].map((id) => ({
  id,
  task: id === MODEL_ALIASES.embed ? "embedding" : "chat",
  supported: true,
}));

export async function loadCatalog(): Promise<{ models: CatalogModel[]; live: boolean }> {
  try {
    const response = await fetch(CATALOG_URL, {
      cf: { cacheTtl: CACHE_SECONDS, cacheEverything: true },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const models = parseCatalog(await response.text());
    if (!models.length) throw new Error("no models recognised");
    return { models, live: true };
  } catch (error) {
    console.error(JSON.stringify({ message: "model catalog unavailable", error: String(error) }));
    return { models: BUILT_IN, live: false };
  }
}

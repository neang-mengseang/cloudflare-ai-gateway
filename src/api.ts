/** OpenAI-compatible endpoints, mounted at /v1. */
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { bearer, sha256 } from "./auth";
import { approximateUsage, estimateNeurons } from "./billing";
import { loadCatalog } from "./catalog";
import { MODEL_ALIASES, resolveModel } from "./config";
import { apiError, BadRequest } from "./errors";
import { buildInput, type Json, readUsage, toCompletion, toOpenAIStream, type StreamResult, type Usage } from "./providers";

type ApiKey = { id: string; rpm: number; allowed_models: string };
type Log = {
  model: string;
  usage?: Usage | null;
  error?: string;
  streamed?: boolean;
  /** Stands in for missing token counts when estimating Neurons. */
  approximate?: Usage;
  /** Set when the stream writes its own log row once it ends. */
  deferred?: boolean;
};
type App = { Bindings: Env; Variables: { key: ApiKey; log: Log } };

export const api = new Hono<App>();

api.use("*", cors());
api.use("*", bodyLimit({ maxSize: 10 * 1024 * 1024, onError: () => apiError(413, "Request body too large") }));

type Entry = {
  keyId: string;
  model: string;
  endpoint: string;
  status: number;
  started: number;
  usage?: Usage | null;
  ttftMs?: number | null;
  streamed?: boolean;
  error?: string | null;
  approximate?: Usage;
};

async function record(env: Env, e: Entry) {
  const now = Date.now();
  const neurons = await estimateNeurons(e.model, e.usage ?? (e.status === 200 ? e.approximate : null));
  return env.DB.prepare(
    `INSERT INTO requests (key_id, model, endpoint, status, prompt_tokens, completion_tokens,
       latency_ms, ttft_ms, streamed, error, created_at, neurons)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(e.keyId, e.model.slice(0, 200), e.endpoint, e.status, e.usage?.prompt_tokens ?? null,
      e.usage?.completion_tokens ?? null, now - e.started, e.ttftMs ?? null, e.streamed ? 1 : 0,
      e.error?.slice(0, 500) ?? null, now, neurons)
    .run()
    .catch((error) => console.error(JSON.stringify({ message: "usage log failed", error: String(error) })));
}

const endpointName = (path: string) =>
  path.endsWith("/chat/completions") ? "chat" : path.endsWith("/embeddings") ? "embeddings" : null;

api.use("*", async (c, next) => {
  const started = Date.now();
  const token = bearer(c.req.header("authorization"));
  const key = token
    ? await c.env.DB.prepare(`SELECT k.id, k.rpm, k.allowed_models FROM api_keys k LEFT JOIN users u ON u.id = k.owner_id
         WHERE k.key_hash = ? AND k.revoked_at IS NULL AND u.disabled_at IS NULL`)
        .bind(await sha256(token))
        .first<ApiKey>()
    : null;
  if (!key) return apiError(401, "Invalid API key", "authentication_error");

  const now = Date.now();
  const window = Math.floor(now / 60_000);
  // Single atomic upsert, so concurrent requests cannot slip past the limit.
  const row = await c.env.DB.prepare(
    `INSERT INTO rate_limits (key_id, window, count) VALUES (?1, ?2, 1)
     ON CONFLICT (key_id) DO UPDATE SET
       count = CASE WHEN window = ?2 THEN count + 1 ELSE 1 END, window = ?2
     RETURNING count`,
  )
    .bind(key.id, window)
    .first<{ count: number }>();
  if (row && row.count > key.rpm) {
    const retry = Math.ceil(((window + 1) * 60_000 - now) / 1000);
    const endpoint = endpointName(c.req.path);
    if (endpoint) {
      c.executionCtx.waitUntil(
        record(c.env, { keyId: key.id, model: "(not read)", endpoint, status: 429, started, error: "Rate limit exceeded" }),
      );
    }
    return apiError(429, "Rate limit exceeded", "rate_limit_error", { "retry-after": String(retry) });
  }

  c.set("key", key);
  c.set("log", { model: "(invalid request)" });
  await next();

  const endpoint = endpointName(c.req.path);
  const log = c.get("log");
  if (endpoint && !log.deferred) {
    // Thrown errors have already been turned into a response by onError at this point.
    const error = log.error ?? (c.res.status >= 400 ? (c.error?.message ?? `HTTP ${c.res.status}`) : null);
    c.executionCtx.waitUntil(record(c.env, { keyId: key.id, endpoint, status: c.res.status, started, ...log, error }));
  }
});

api.get("/models", async (c) => {
  const allowed: string[] = JSON.parse(c.get("key").allowed_models);
  const { models } = await loadCatalog();
  const ids = [...Object.keys(MODEL_ALIASES), ...models.filter((m) => m.supported).map((m) => m.id)].filter(
    (id) => !allowed.length || allowed.includes(resolveModel(id)),
  );
  return c.json({ object: "list", data: ids.map((id) => ({ id, object: "model", owned_by: "gateway" })) });
});

async function readBody(request: Request): Promise<Json> {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || typeof (body as Json).model !== "string") {
    throw new BadRequest("Body must be JSON with a string 'model' field.");
  }
  return body as Json;
}

function assertAllowed(key: ApiKey, model: string) {
  const allowed: string[] = JSON.parse(key.allowed_models);
  return allowed.length && !allowed.includes(model)
    ? apiError(403, `This API key cannot use model '${model}'`, "permission_error")
    : null;
}

function runModel(env: Env, model: string, input: Json): Promise<any> {
  // Model IDs are chosen at runtime, so the binding's per-model overloads cannot apply.
  const ai = env.AI as unknown as { run(model: string, input: Json, options: Json): Promise<any> };
  return ai.run(model, input, { gateway: { id: env.AI_GATEWAY_ID } });
}

api.post("/chat/completions", async (c) => {
  const body = await readBody(c.req.raw);
  if (!Array.isArray(body.messages) || !body.messages.length) throw new BadRequest("'messages' must be a non-empty array.");
  const model = resolveModel(body.model);
  c.set("log", { model });
  const denied = assertAllowed(c.get("key"), model);
  if (denied) return denied;
  const key = c.get("key");

  const log: Log = { model, streamed: body.stream === true };
  c.set("log", log);
  const input = buildInput(model, body);
  // Without this, OpenAI-style providers report no token counts for streams.
  if (log.streamed && (model.startsWith("openai/") || model.startsWith("@cf/"))) {
    input.stream_options = { ...input.stream_options, include_usage: true };
  }
  const started = Date.now();

  try {
    const result = await runModel(c.env, model, input);
    if (result instanceof ReadableStream) {
      log.deferred = true;
      let done!: (result: StreamResult) => void;
      const finished = new Promise<StreamResult>((resolve) => (done = resolve));
      c.executionCtx.waitUntil(
        finished.then(({ outputChars, ...r }) =>
          record(c.env, {
            keyId: key.id, model, endpoint: "chat", started, streamed: true,
            approximate: approximateUsage(body.messages, outputChars), ...r,
          })),
      );
      const includeUsage = body.stream_options?.include_usage === true;
      return new Response(toOpenAIStream(model, result, { started, includeUsage }, done), {
        headers: { "content-type": "text/event-stream", "cache-control": "no-cache" },
      });
    }
    const completion = toCompletion(model, result);
    log.usage = readUsage(result);
    log.approximate = approximateUsage(body.messages, completion.choices?.[0]?.message?.content ?? "");
    return c.json(completion);
  } catch (error) {
    return modelError(log, error);
  }
});

function modelError(log: Log, error: unknown) {
  log.error = error instanceof Error ? error.message : "unknown error";
  console.error(JSON.stringify({ message: "model call failed", model: log.model, error: log.error }));
  return apiError(502, `Model request failed: ${log.error}`, "api_error");
}

api.post("/embeddings", async (c) => {
  const body = await readBody(c.req.raw);
  const input: unknown[] = [body.input].flat();
  if (!input.length || !input.every((v) => typeof v === "string")) {
    throw new BadRequest("'input' must be a string or an array of strings.");
  }
  const model = resolveModel(body.model);
  const log: Log = { model };
  c.set("log", log);
  const denied = assertAllowed(c.get("key"), model);
  if (denied) return denied;

  try {
    const result = await runModel(c.env, model, model.startsWith("@cf/") ? { text: input } : { input });
    // Workers AI returns { data: number[][] }; other providers already use OpenAI's shape.
    const data = (result.data as any[]).map((item, index) =>
      Array.isArray(item) ? { object: "embedding", index, embedding: item } : item,
    );
    log.usage = readUsage(result);
    log.approximate = approximateUsage(input.join(""));
    return c.json({ object: "list", data, model, usage: log.usage ?? { prompt_tokens: 0, total_tokens: 0 } });
  } catch (error) {
    return modelError(log, error);
  }
});

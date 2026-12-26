import { applyD1Migrations, createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import app from "../src/index";

type Call = { model: string; input: any };
const calls: Call[] = [];

function sse(...events: unknown[]) {
  const text = events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join("");
  return new Response(text).body!;
}

const AI = {
  async run(model: string, input: any) {
    calls.push({ model, input });
    if (model.startsWith("anthropic/")) {
      return input.stream
        ? sse(
            { type: "message_start", message: { usage: { input_tokens: 3, output_tokens: 1 } } },
            { type: "content_block_delta", delta: { type: "text_delta", text: "Hi" } },
            { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 2 } },
          )
        : { type: "message", content: [{ type: "text", text: "Hi" }], stop_reason: "end_turn", usage: { input_tokens: 3, output_tokens: 2 } };
    }
    if (model === "@cf/baai/bge-m3") return { data: [[0.1, 0.2]] };
    return { response: "Hello" };
  },
};

async function request(path: string, token?: string, body?: unknown, method = body ? "POST" : "GET") {
  const ctx = createExecutionContext();
  const response = await app.fetch(
    new Request(`https://gateway.test${path}`, {
      method,
      headers: { ...(token && { authorization: `Bearer ${token}` }), "content-type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    }),
    { ...env, AI } as unknown as Env,
    ctx,
  );
  const text = await response.text();
  await waitOnExecutionContext(ctx);
  return { status: response.status, text, json: () => JSON.parse(text) };
}

const ADMIN = "test-admin-token-0123456789";
const createKey = async (extra: object = {}) =>
  (await request("/admin/api/keys", ADMIN, { name: "test", ...extra })).json() as { id: string; key: string };
const chat = (key: string, model: string, extra: object = {}) =>
  request("/v1/chat/completions", key, { model, messages: [{ role: "user", content: "hey" }], ...extra });

beforeAll(async () => {
  await applyD1Migrations(env.DB, (env as any).TEST_MIGRATIONS);
});

describe("auth", () => {
  it("rejects bad admin and API tokens", async () => {
    expect((await request("/admin/api/keys", "wrong")).status).toBe(401);
    expect((await request("/v1/models")).status).toBe(401);
    expect((await chat("cag_nope", "fast")).status).toBe(401);
  });

  it("rejects a revoked key", async () => {
    const { id, key } = await createKey();
    expect((await request(`/admin/api/keys/${id}`, ADMIN, undefined, "DELETE")).status).toBe(204);
    expect((await request("/v1/models", key)).status).toBe(401);
  });
});

describe("gateway", () => {
  it("resolves aliases and normalises Workers AI output", async () => {
    const { key } = await createKey();
    const res = await chat(key, "fast");
    expect(res.json().choices[0].message.content).toBe("Hello");
    expect(calls.at(-1)!.model).toBe("@cf/zai-org/glm-4.7-flash");
  });

  it("translates Anthropic requests and responses", async () => {
    const { key } = await createKey();
    const res = await request("/v1/chat/completions", key, {
      model: "anthropic/claude-haiku-5.5",
      messages: [{ role: "system", content: "be brief" }, { role: "user", content: "hey" }],
    });
    expect(calls.at(-1)!.input).toEqual({ system: "be brief", messages: [{ role: "user", content: "hey" }], max_tokens: 1024 });
    expect(res.json().usage.total_tokens).toBe(5);
  });

  it("translates streams and records their usage", async () => {
    const { key } = await createKey();
    const res = await chat(key, "anthropic/claude-haiku-5.5", { stream: true });
    expect(res.text).toContain('"delta":{"content":"Hi"}');
    expect(res.text).toContain('"finish_reason":"stop"');
    expect(res.text.trim().endsWith("data: [DONE]")).toBe(true);
    const usage = (await request("/admin/api/usage", ADMIN)).json();
    expect(usage.recent[0]).toMatchObject({ model: "anthropic/claude-haiku-5.5", status: 200 });
  });

  it("returns OpenAI-shaped embeddings", async () => {
    const { key } = await createKey();
    const res = await request("/v1/embeddings", key, { model: "embed", input: "hi" });
    expect(res.json().data[0]).toEqual({ object: "embedding", index: 0, embedding: [0.1, 0.2] });
  });

  it("enforces model restrictions and rate limits", async () => {
    const { key } = await createKey({ rpm: 2, allowed_models: ["fast"] });
    expect((await chat(key, "smart")).status).toBe(403);
    expect((await chat(key, "fast")).status).toBe(200);
    expect((await chat(key, "fast")).status).toBe(429);
  });

  it("reports usage per API key", async () => {
    const a = await createKey();
    const b = await createKey();
    await chat(a.key, "fast");
    await chat(a.key, "fast");
    await chat(b.key, "fast");
    const one = (await request(`/admin/api/usage?key=${a.id}&range=7d`, ADMIN)).json();
    expect(one.totals.requests).toBe(2);
    expect(one.recent).toHaveLength(2);
    const all = (await request("/admin/api/usage", ADMIN)).json();
    expect(all.keys.find((k: any) => k.key_id === b.id).requests).toBe(1);
    expect((await request("/admin/api/usage?range=1y", ADMIN)).status).toBe(400);
  });

  it("tracks rejected, failed and streamed requests", async () => {
    const { id, key } = await createKey({ rpm: 3, allowed_models: ["anthropic/claude-haiku-5.5"] });
    await chat(key, "smart");
    await request("/v1/chat/completions", key, { model: "anthropic/claude-haiku-5.5" });
    await chat(key, "anthropic/claude-haiku-5.5", { stream: true });
    await chat(key, "anthropic/claude-haiku-5.5");

    const usage = (await request(`/admin/api/usage?key=${id}`, ADMIN)).json();
    expect(usage.recent.map((r: any) => r.status).sort()).toEqual([200, 400, 403, 429]);
    expect(usage.totals).toMatchObject({ requests: 4, errors: 3, rate_limited: 1, prompt_tokens: 3, completion_tokens: 2 });
    expect(usage.recent.find((r: any) => r.streamed).ttft_ms).not.toBeNull();
    expect(usage.series.reduce((n: number, p: any) => n + p.requests, 0)).toBe(4);
    const csv = await request(`/admin/api/export?key=${id}`, ADMIN);
    expect(csv.text.split("\n")).toHaveLength(5);
  });

  it("rejects malformed bodies", async () => {
    const { key } = await createKey();
    expect((await request("/v1/chat/completions", key, { model: "fast" })).status).toBe(400);
  });
});

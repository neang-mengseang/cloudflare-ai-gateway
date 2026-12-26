import { applyD1Migrations, createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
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

let ADMIN = "";
const createKey = async (extra: object = {}) =>
  (await request("/admin/api/keys", ADMIN, { name: "test", ...extra })).json() as { id: string; key: string };
const chat = (key: string, model: string, extra: object = {}) =>
  request("/v1/chat/completions", key, { model, messages: [{ role: "user", content: "hey" }], ...extra });

const PRICING = "| @cf/zai-org/glm-4.7-flash | $1 | 1,000,000 neurons per M input tokens <br> 2000000 neurons per M output tokens |";
let outbound: (url: string) => Response;
const offline = (url: string) => {
  if (url.includes("/pricing/")) return new Response(PRICING);
  throw new Error("offline");
};

beforeEach(() => {
  vi.restoreAllMocks();
  outbound = offline;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => outbound(String(input instanceof Request ? input.url : input)));
});

beforeAll(async () => {
  await applyD1Migrations(env.DB, (env as any).TEST_MIGRATIONS);
  ADMIN = (await request("/admin/api/auth/setup", undefined, { username: "owner", password: PASSWORD })).json().token;
});

const PASSWORD = "correct-horse-battery";
const login = (username: string, password = PASSWORD) => request("/admin/api/auth/login", undefined, { username, password });

describe("accounts", () => {
  it("allows setup only for the first user", async () => {
    expect((await request("/admin/api/auth/status")).json()).toEqual({ needs_setup: false });
    const again = await request("/admin/api/auth/setup", undefined, { username: "intruder", password: PASSWORD });
    expect(again.status).toBe(403);
    expect((await request("/admin/api/me", ADMIN)).json().user).toMatchObject({ username: "owner", role: "admin", is_owner: 1 });
  });

  it("limits members to their own keys and protects the owner", async () => {
    expect((await request("/admin/api/users", ADMIN, { username: "mia", password: PASSWORD })).status).toBe(201);
    const member = (await login("mia")).json().token;
    const mine = (await request("/admin/api/keys", member, { name: "mine" })).json();
    const theirs = await createKey();
    await chat(theirs.key, "fast");

    expect((await request("/admin/api/keys", member)).json().keys.map((k: any) => k.name)).toEqual(["mine"]);
    expect((await request(`/admin/api/usage?key=${theirs.id}`, member)).json().totals.requests).toBe(0);
    expect((await request(`/admin/api/keys/${theirs.id}`, member, undefined, "DELETE")).status).toBe(404);
    expect((await request("/admin/api/users", member)).status).toBe(403);
    expect((await request("/admin/api/keys", member, { name: "big", rpm: 9999 })).status).toBe(400);

    const users = (await request("/admin/api/users", ADMIN)).json().users;
    const id = (name: string) => users.find((u: any) => u.username === name).id;
    expect((await request(`/admin/api/users/${id("owner")}`, ADMIN, { disabled: true }, "PATCH")).status).toBe(403);
    expect((await request(`/admin/api/users/${id("mia")}`, ADMIN, { disabled: true }, "PATCH")).status).toBe(204);
    expect((await request("/admin/api/me", member)).status).toBe(401);
    expect((await chat(mine.key, "fast")).status).toBe(401);
    expect((await login("mia")).status).toBe(401);
  });

  it("changes a password, ends old sessions and throttles guessing", async () => {
    await request("/admin/api/users", ADMIN, { username: "sam", password: PASSWORD });
    const old = (await login("sam")).json().token;
    const changed = await request("/admin/api/password", old, { current_password: PASSWORD, new_password: "another-long-one" });
    expect(changed.status).toBe(200);
    expect((await request("/admin/api/me", old)).status).toBe(401);
    let status = 0;
    for (let i = 0; i < 12; i++) status = (await login("sam", "wrong-password")).status;
    expect(status).toBe(429);
  });
});

describe("auth", () => {
  it("rejects bad session and API tokens", async () => {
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

  it("lists models live from the catalog, with a fallback", async () => {
    const card = (id: string, text: string) => `[![logo](x.svg)<h3>${id}</h3>${text}](https://developers.cloudflare.com/ai/models/${id}/)`;
    const page = [
      card("anthropic/claude-x", "AnthropicText Generation Chat model."),
      card("@cf/baai/bge-m3", "BAAIText Embeddings Embeds."),
      card("openai/gpt-5.5-pro", "OpenAIText Generation Responses only."),
      card("bria/painter", "BriaText-to-Image Good at Text Generation inside pictures."),
    ].join("\n\n");
    outbound = () => new Response(page);
    const live = (await request("/admin/api/models", ADMIN)).json();
    expect(live.live).toBe(true);
    expect(live.models).toEqual([
      { id: "@cf/baai/bge-m3", task: "embedding", supported: true },
      { id: "anthropic/claude-x", task: "chat", supported: true },
      { id: "openai/gpt-5.5-pro", task: "chat", supported: false },
    ]);
    const { key } = await createKey();
    const ids = (await request("/v1/models", key)).json().data.map((m: any) => m.id);
    expect(ids).toContain("anthropic/claude-x");
    expect(ids).not.toContain("openai/gpt-5.5-pro");

    outbound = offline;
    const fallback = (await request("/admin/api/models", ADMIN)).json();
    expect(fallback.live).toBe(false);
    expect(fallback.models.length).toBeGreaterThan(0);
  });

  it("estimates neurons and reports account credit", async () => {
    const real = AI.run;
    AI.run = async () => ({ choices: [], usage: { prompt_tokens: 100, completion_tokens: 50 } }) as any;
    const before = (await request("/admin/api/billing", ADMIN)).json();
    const { id, key } = await createKey();
    await chat(key, "fast");
    AI.run = real;

    const after = (await request("/admin/api/billing", ADMIN)).json();
    expect(after.free.used - before.free.used).toBe(200);
    expect((await request(`/admin/api/usage?key=${id}`, ADMIN)).json().recent[0].neurons).toBe(200);

    // A model that reports no token counts is still estimated from text length.
    const silent = await createKey();
    await chat(silent.key, "fast");
    expect((await request(`/admin/api/usage?key=${silent.id}`, ADMIN)).json().totals.neurons).toBeGreaterThan(0);
    expect(after.account).toEqual({ configured: false });
    expect((await request(`/admin/api/usage?key=${id}`, ADMIN)).json().totals.neurons).toBe(200);

    outbound = (url) =>
      url.endsWith("/credit-balance")
        ? Response.json({ success: true, errors: [], result: { balance: 1234 } })
        : Response.json({ errors: [{ message: "token lacks analytics permission" }] });
    Object.assign(env, { CF_ACCOUNT_ID: "acct", CF_API_TOKEN: "test" });
    const configured = (await request("/admin/api/billing", ADMIN)).json().account;
    Object.assign(env, { CF_ACCOUNT_ID: undefined, CF_API_TOKEN: undefined });
    expect(configured.credits.data).toBe(12.34);
    expect(configured.spend.error).toBe("token lacks analytics permission");

    await request("/admin/api/users", ADMIN, { username: "billie", password: PASSWORD });
    await env.DB.prepare("DELETE FROM rate_limits WHERE key_id = 'login:local'").run(); // an earlier test used up the attempts
    expect((await request("/admin/api/billing", (await login("billie")).json().token)).status).toBe(403);
  });

  it("rejects malformed bodies", async () => {
    const { key } = await createKey();
    expect((await request("/v1/chat/completions", key, { model: "fast" })).status).toBe(400);
  });
});

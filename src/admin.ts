/** Dashboard API, mounted at /admin/api. Everything except /auth needs a signed-in user. */
import { Hono } from "hono";
import { generateKey, sha256 } from "./auth";
import { accountBilling, FREE_NEURONS_PER_DAY, startOfUtcDay } from "./billing";
import { loadCatalog } from "./catalog";
import { MODEL_ALIASES, resolveModel } from "./config";
import { apiError } from "./errors";
import { accountRoutes, type AdminApp, authRoutes, requireUser, type User, userRoutes } from "./users";

export const admin = new Hono<AdminApp>();

admin.route("/auth", authRoutes);
admin.use("*", requireUser);
admin.route("/", accountRoutes);
admin.route("/users", userRoutes);

/** NULL for admins (see everything), otherwise the member's own ID. */
const scope = (user: User) => (user.role === "admin" ? null : user.id);

admin.get("/keys", async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT id, name, key_preview, rpm, allowed_models, created_at, revoked_at,
       (SELECT MAX(created_at) FROM requests WHERE key_id = api_keys.id) AS last_used_at,
       (SELECT username FROM users WHERE id = api_keys.owner_id) AS owner
     FROM api_keys WHERE ?1 IS NULL OR owner_id = ?1 ORDER BY created_at DESC`,
  )
    .bind(scope(c.get("user")))
    .all<{ allowed_models: string }>();
  return c.json({ keys: results.map((k) => ({ ...k, allowed_models: JSON.parse(k.allowed_models) })) });
});

admin.post("/keys", async (c) => {
  const body = await c.req
    .json<{ name?: unknown; rpm?: unknown; allowed_models?: unknown }>()
    .catch(() => null);
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const rpm = body?.rpm === undefined ? Number(c.env.DEFAULT_RPM) : body.rpm;
  const models = body?.allowed_models ?? [];
  if (!name || name.length > 100) return apiError(400, "'name' is required (max 100 characters).");
  if (typeof rpm !== "number" || !Number.isInteger(rpm) || rpm < 1) return apiError(400, "'rpm' must be a positive integer.");
  if (!Array.isArray(models) || !models.every((m) => typeof m === "string")) {
    return apiError(400, "'allowed_models' must be an array of strings.");
  }

  const user = c.get("user");
  if (user.role !== "admin" && rpm > Number(c.env.DEFAULT_RPM)) {
    return apiError(400, `Members can set at most ${c.env.DEFAULT_RPM} requests per minute.`);
  }

  const key = generateKey();
  const id = crypto.randomUUID();
  await c.env.DB.prepare(
    "INSERT INTO api_keys (id, name, key_hash, key_preview, rpm, allowed_models, created_at, owner_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
  )
    .bind(id, name, await sha256(key), `${key.slice(0, 8)}…${key.slice(-4)}`, rpm, JSON.stringify(models.map(resolveModel)), Date.now(), user.id)
    .run();
  // The plaintext key is returned here only; the database keeps its hash.
  return c.json({ id, key }, 201);
});

admin.delete("/keys/:id", async (c) => {
  const { meta } = await c.env.DB.prepare("UPDATE api_keys SET revoked_at = ?1 WHERE id = ?2 AND revoked_at IS NULL AND (?3 IS NULL OR owner_id = ?3)")
    .bind(Date.now(), c.req.param("id"), scope(c.get("user")))
    .run();
  return meta.changes ? c.body(null, 204) : apiError(404, "Key not found");
});

const RANGES: Record<string, number> = { "24h": 1, "7d": 7, "30d": 30 };

const DAY = 24 * 60 * 60 * 1000;
const WHERE = `r.created_at > ?1 AND (?2 IS NULL OR r.key_id = ?2)
  AND (?3 IS NULL OR r.key_id IN (SELECT id FROM api_keys WHERE owner_id = ?3))`;

function filters(query: (name: string) => string | undefined) {
  const days = RANGES[query("range") ?? "24h"];
  if (!days) return null;
  return { days, since: Date.now() - days * DAY, keyId: query("key") || null };
}

const DETAIL = `r.created_at, k.name AS key_name, r.key_id, r.model, r.endpoint, r.status, r.streamed,
  r.prompt_tokens, r.completion_tokens, r.latency_ms, r.ttft_ms, r.neurons, r.error
  FROM requests r LEFT JOIN api_keys k ON k.id = r.key_id`;

/** Everything a key can be pointed at, for the model picker and catalogue. */
admin.get("/models", async (c) => {
  const { models, live } = await loadCatalog();
  return c.json({ models, live, aliases: MODEL_ALIASES, fetched_at: Date.now() });
});

/** Free allowance, credit and spend are account-wide, so only admins see them. */
admin.get("/billing", async (c) => {
  if (c.get("user").role !== "admin") return apiError(403, "Only admins can see billing.", "permission_error");
  const since = startOfUtcDay();
  const today = await c.env.DB.prepare(
    `SELECT COALESCE(SUM(neurons), 0) AS used,
       COALESCE(SUM(neurons IS NULL AND status = 200 AND model LIKE '@cf/%'), 0) AS unestimated
     FROM requests WHERE created_at >= ?`,
  )
    .bind(since)
    .first<{ used: number; unestimated: number }>();
  return c.json({
    free: { limit: FREE_NEURONS_PER_DAY, used: today!.used, unestimated: today!.unestimated, resets_at: since + 24 * 60 * 60 * 1000 },
    account: await accountBilling(c.env),
  });
});

/** ?range=24h|7d|30d and optional ?key=<id> to look at a single API key. */
admin.get("/usage", async (c) => {
  const f = filters((name) => c.req.query(name));
  if (!f) return apiError(400, "'range' must be 24h, 7d or 30d.");
  const bucket = f.days === 1 ? DAY / 24 : DAY;
  const columns = `COUNT(*) AS requests,
    COALESCE(SUM(r.status >= 400), 0) AS errors,
    COALESCE(SUM(r.status = 429), 0) AS rate_limited,
    COALESCE(SUM(r.prompt_tokens), 0) AS prompt_tokens,
    COALESCE(SUM(r.completion_tokens), 0) AS completion_tokens,
    CAST(COALESCE(AVG(r.latency_ms), 0) AS INTEGER) AS avg_latency_ms,
    CAST(AVG(r.ttft_ms) AS INTEGER) AS avg_ttft_ms,
    COALESCE(SUM(r.neurons), 0) AS neurons`;
  const owner = scope(c.get("user"));
  const query = (sql: string) => c.env.DB.prepare(sql).bind(f.since, f.keyId, owner);
  const [totals, p95, series, models, keys, statuses, recent, flows] = await c.env.DB.batch([
    query(`SELECT ${columns} FROM requests r WHERE ${WHERE}`),
    query(`SELECT r.latency_ms AS value FROM requests r WHERE ${WHERE} ORDER BY r.latency_ms
      LIMIT 1 OFFSET (SELECT CAST(COUNT(*) * 0.95 AS INTEGER) FROM requests r WHERE ${WHERE})`),
    query(`SELECT CAST(r.created_at / ${bucket} AS INTEGER) * ${bucket} AS time, ${columns}
      FROM requests r WHERE ${WHERE} GROUP BY time ORDER BY time`),
    query(`SELECT r.model, ${columns} FROM requests r WHERE ${WHERE} GROUP BY r.model ORDER BY requests DESC`),
    query(`SELECT r.key_id, ${columns} FROM requests r WHERE ${WHERE} GROUP BY r.key_id`),
    query(`SELECT r.status, COUNT(*) AS requests FROM requests r WHERE ${WHERE} GROUP BY r.status ORDER BY r.status`),
    query(`SELECT ${DETAIL} WHERE ${WHERE} ORDER BY r.id DESC LIMIT 100`),
    query(`SELECT r.key_id, r.model, COUNT(*) AS requests FROM requests r WHERE ${WHERE} GROUP BY r.key_id, r.model`),
  ]);
  const p95Row = p95.results[0] as { value: number } | undefined;
  return c.json({
    totals: { ...(totals.results[0] as object), p95_latency_ms: p95Row?.value ?? 0 },
    bucket_ms: bucket,
    since: f.since,
    series: series.results,
    models: models.results,
    keys: keys.results,
    statuses: statuses.results,
    recent: recent.results,
    flows: flows.results,
  });
});

/** Quotes a CSV cell and defuses values a spreadsheet would run as a formula. */
function csvCell(value: unknown) {
  let text = value == null ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

/** Same filters as /usage; newest 10,000 requests. */
admin.get("/export", async (c) => {
  const f = filters((name) => c.req.query(name));
  if (!f) return apiError(400, "'range' must be 24h, 7d or 30d.");
  const { results } = await c.env.DB.prepare(`SELECT ${DETAIL} WHERE ${WHERE} ORDER BY r.id DESC LIMIT 10000`)
    .bind(f.since, f.keyId, scope(c.get("user")))
    .all<Record<string, unknown>>();
  const names = ["created_at", "key_name", "key_id", "model", "endpoint", "status", "streamed",
    "prompt_tokens", "completion_tokens", "neurons", "latency_ms", "ttft_ms", "error"];
  const rows = results.map((r) =>
    names.map((n) => csvCell(n === "created_at" ? new Date(r[n] as number).toISOString() : r[n])).join(","),
  );
  return new Response([names.join(","), ...rows].join("\n"), {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="usage.csv"' },
  });
});

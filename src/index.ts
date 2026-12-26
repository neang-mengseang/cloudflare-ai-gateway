import { Hono } from "hono";
import { admin } from "./admin";
import { api } from "./api";
import { apiError, BadRequest } from "./errors";

const app = new Hono<{ Bindings: Env }>();

app.route("/v1", api);
app.route("/admin/api", admin);
app.get("/health", (c) => c.json({ ok: true }));
app.notFound(() => apiError(404, "Not found"));
app.onError((error) => {
  if (error instanceof BadRequest) return apiError(400, error.message);
  console.error(JSON.stringify({ message: "unhandled error", error: String(error) }));
  return apiError(500, "Internal error", "api_error");
});

export default {
  fetch: app.fetch,
  /** Daily cron: drop request logs older than the retention period. */
  async scheduled(_event: ScheduledController, env: Env) {
    const days = Number(env.LOG_RETENTION_DAYS) || 90;
    await env.DB.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(Date.now()).run();
    await env.DB.prepare("DELETE FROM requests WHERE created_at < ?")
      .bind(Date.now() - days * 24 * 60 * 60 * 1000)
      .run();
  },
} satisfies ExportedHandler<Env>;

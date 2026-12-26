/** Accounts, sessions and user management, mounted inside /admin/api. */
import { Hono, type MiddlewareHandler } from "hono";
import { bearer, generateSession, hashPassword, sha256, verifyPassword } from "./auth";
import { apiError, BadRequest } from "./errors";

export type User = { id: string; username: string; role: "admin" | "member"; is_owner: number };
export type AdminApp = { Bindings: Env; Variables: { user: User } };

const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const LOGIN_ATTEMPTS_PER_MINUTE = 10;

async function body(request: Request): Promise<Record<string, unknown>> {
  const value = await request.json().catch(() => null);
  if (!value || typeof value !== "object") throw new BadRequest("Body must be a JSON object.");
  return value as Record<string, unknown>;
}

function username(value: unknown) {
  const name = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!/^[a-z0-9_.-]{3,32}$/.test(name)) throw new BadRequest("Username must be 3-32 characters: letters, numbers, dot, dash or underscore.");
  return name;
}

function password(value: unknown) {
  if (typeof value !== "string" || value.length < 10 || value.length > 200) {
    throw new BadRequest("Password must be 10-200 characters.");
  }
  return value;
}

async function startSession(env: Env, userId: string) {
  const token = generateSession();
  await env.DB.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)")
    .bind(await sha256(token), userId, Date.now() + SESSION_MS)
    .run();
  return token;
}

export const requireUser: MiddlewareHandler<AdminApp> = async (c, next) => {
  const token = bearer(c.req.header("authorization"));
  const user = token
    ? await c.env.DB.prepare(
        `SELECT u.id, u.username, u.role, u.is_owner FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ? AND s.expires_at > ? AND u.disabled_at IS NULL`,
      )
        .bind(await sha256(token), Date.now())
        .first<User>()
    : null;
  if (!user) return apiError(401, "Sign in to continue.", "authentication_error");
  c.set("user", user);
  await next();
};

/** Public: status, first-account setup and sign-in. */
export const authRoutes = new Hono<AdminApp>();

authRoutes.get("/status", async (c) => {
  const row = await c.env.DB.prepare("SELECT 1 FROM users LIMIT 1").first();
  return c.json({ needs_setup: !row });
});

authRoutes.post("/setup", async (c) => {
  const input = await body(c.req.raw);
  const name = username(input.username);
  const id = crypto.randomUUID();
  // One statement, so two people submitting at once cannot both become the first user.
  const { meta } = await c.env.DB.prepare(
    `INSERT INTO users (id, username, password_hash, role, is_owner, created_at)
     SELECT ?, ?, ?, 'admin', 1, ? WHERE NOT EXISTS (SELECT 1 FROM users)`,
  )
    .bind(id, name, await hashPassword(password(input.password)), Date.now())
    .run();
  if (!meta.changes) return apiError(403, "Setup is already complete. Sign in instead.", "permission_error");
  return c.json({ token: await startSession(c.env, id) }, 201);
});

authRoutes.post("/login", async (c) => {
  const ip = c.req.header("cf-connecting-ip") ?? "local";
  const window = Math.floor(Date.now() / 60_000);
  const attempts = await c.env.DB.prepare(
    `INSERT INTO rate_limits (key_id, window, count) VALUES (?1, ?2, 1)
     ON CONFLICT (key_id) DO UPDATE SET count = CASE WHEN window = ?2 THEN count + 1 ELSE 1 END, window = ?2
     RETURNING count`,
  )
    .bind(`login:${ip}`, window)
    .first<{ count: number }>();
  if (attempts && attempts.count > LOGIN_ATTEMPTS_PER_MINUTE) {
    return apiError(429, "Too many sign-in attempts. Wait a minute.", "rate_limit_error", { "retry-after": "60" });
  }

  const input = await body(c.req.raw);
  const name = typeof input.username === "string" ? input.username.trim().toLowerCase() : "";
  const user = await c.env.DB.prepare("SELECT id, password_hash FROM users WHERE username = ? AND disabled_at IS NULL")
    .bind(name)
    .first<{ id: string; password_hash: string }>();
  const given = typeof input.password === "string" ? input.password.slice(0, 200) : "";
  if (!(await verifyPassword(given, user?.password_hash))) {
    return apiError(401, "Wrong username or password.", "authentication_error");
  }
  return c.json({ token: await startSession(c.env, user!.id) });
});

/** Signed-in routes for one's own account. */
export const accountRoutes = new Hono<AdminApp>();

accountRoutes.get("/me", (c) => c.json({ user: c.get("user") }));

accountRoutes.post("/logout", async (c) => {
  const token = bearer(c.req.header("authorization"))!;
  await c.env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await sha256(token)).run();
  return c.body(null, 204);
});

accountRoutes.post("/password", async (c) => {
  const input = await body(c.req.raw);
  const next = password(input.new_password);
  const user = c.get("user");
  const row = await c.env.DB.prepare("SELECT password_hash FROM users WHERE id = ?").bind(user.id).first<{ password_hash: string }>();
  if (!(await verifyPassword(String(input.current_password ?? ""), row?.password_hash))) {
    return apiError(400, "Current password is wrong.");
  }
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE users SET password_hash = ? WHERE id = ?").bind(await hashPassword(next), user.id),
    // Sign out everywhere, including a stolen session.
    c.env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(user.id),
  ]);
  return c.json({ token: await startSession(c.env, user.id) });
});

/** Admin only. */
export const userRoutes = new Hono<AdminApp>();

userRoutes.use("*", async (c, next) => {
  if (c.get("user").role !== "admin") return apiError(403, "Only admins can manage users.", "permission_error");
  await next();
});

userRoutes.get("/", async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT id, username, role, is_owner, created_at, disabled_at,
       (SELECT COUNT(*) FROM api_keys WHERE owner_id = users.id AND revoked_at IS NULL) AS active_keys
     FROM users ORDER BY created_at`,
  ).all();
  return c.json({ users: results });
});

userRoutes.post("/", async (c) => {
  const input = await body(c.req.raw);
  const name = username(input.username);
  const role = input.role ?? "member";
  if (role !== "admin" && role !== "member") return apiError(400, "'role' must be admin or member.");
  const hash = await hashPassword(password(input.password));
  const { meta } = await c.env.DB.prepare(
    "INSERT OR IGNORE INTO users (id, username, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)",
  )
    .bind(crypto.randomUUID(), name, hash, role, Date.now())
    .run();
  return meta.changes ? c.body(null, 201) : apiError(409, "That username is taken.");
});

/** Change role, disable or enable, or reset the password. */
userRoutes.patch("/:id", async (c) => {
  const input = await body(c.req.raw);
  const id = c.req.param("id");
  const target = await c.env.DB.prepare("SELECT is_owner FROM users WHERE id = ?").bind(id).first<{ is_owner: number }>();
  if (!target) return apiError(404, "User not found.");
  if (target.is_owner) return apiError(403, "The platform admin cannot be changed here.", "permission_error");
  if (id === c.get("user").id) return apiError(403, "You cannot change your own account here.", "permission_error");

  const changes: D1PreparedStatement[] = [];
  const update = (sql: string, ...values: unknown[]) => changes.push(c.env.DB.prepare(sql).bind(...values, id));
  if (input.role !== undefined) {
    if (input.role !== "admin" && input.role !== "member") return apiError(400, "'role' must be admin or member.");
    update("UPDATE users SET role = ? WHERE id = ?", input.role);
  }
  if (input.disabled !== undefined) {
    update("UPDATE users SET disabled_at = ? WHERE id = ?", input.disabled ? Date.now() : null);
  }
  if (input.password !== undefined) {
    update("UPDATE users SET password_hash = ? WHERE id = ?", await hashPassword(password(input.password)));
  }
  if (!changes.length) return apiError(400, "Nothing to change.");
  if (input.disabled || input.password !== undefined) update("DELETE FROM sessions WHERE user_id = ?");
  await c.env.DB.batch(changes);
  return c.body(null, 204);
});

const $ = (selector) => document.querySelector(selector);
let token = sessionStorage.getItem("admin-token");

async function call(path, options = {}) {
  const response = await fetch(`/admin/api${path}`, {
    ...options,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
  });
  if (response.status === 401) signOut();
  const data = response.status === 204 ? null : await response.json();
  if (!response.ok) throw new Error(data.error.message);
  return data;
}

async function guard(task) {
  $("#error").hidden = true;
  try {
    await task();
  } catch (error) {
    $("#error").textContent = error.message;
    $("#error").hidden = false;
  }
}

function signOut() {
  sessionStorage.removeItem("admin-token");
  token = null;
  $("#app").hidden = true;
  $("#login").hidden = false;
  $("#new-key").hidden = true;
  $("#key-filter").replaceChildren();
}

// All values go in through textContent, so key names and model IDs are never parsed as HTML.
function el(tag, content) {
  const node = document.createElement(tag);
  node.append(content);
  return node;
}

function table(target, headers, rows) {
  const head = document.createElement("tr");
  head.append(...headers.map((h) => el("th", h)));
  const body = rows.map((cells) => {
    const row = document.createElement("tr");
    row.append(...cells.map((c) => el("td", c)));
    return row;
  });
  $(target).replaceChildren(head, ...body);
}

async function load() {
  const selected = $("#key-filter").value;
  const query = new URLSearchParams({ range: $("#range").value });
  // The key table always covers every key; the cards and other tables follow the filter.
  const [{ keys }, all] = await Promise.all([call("/keys"), call(`/usage?${query}`)]);
  if (selected) query.set("key", selected);
  const usage = selected ? await call(`/usage?${query}`) : all;
  const stats = new Map(all.keys.map((s) => [s.key_id, s]));
  $("#key-filter").replaceChildren(
    new Option("All keys", ""),
    ...keys.map((k) => new Option(`${k.name} (${k.key_preview})`, k.id)),
  );
  $("#key-filter").value = selected;
  $("#login").hidden = true;
  $("#app").hidden = false;

  const t = usage.totals;
  const rate = t.requests ? `${((1 - t.errors / t.requests) * 100).toFixed(1)}%` : "—";
  $("#totals").replaceChildren(
    ...[
      ["Requests", t.requests],
      ["Errors", t.errors],
      ["Success rate", rate],
      ["Rate limited", t.rate_limited],
      ["Total tokens", t.prompt_tokens + t.completion_tokens],
      ["Prompt tokens", t.prompt_tokens],
      ["Completion tokens", t.completion_tokens],
      ["Avg latency (ms)", t.avg_latency_ms],
      ["p95 latency (ms)", t.p95_latency_ms],
      ["Avg first token (ms)", t.avg_ttft_ms ?? "—"],
    ].map(([label, value]) => {
      const card = el("div", el("dt", label));
      card.append(el("dd", value.toLocaleString()));
      return card;
    }),
  );

  chart(usage);
  $("#statuses").textContent = usage.statuses.length
    ? `Status codes: ${usage.statuses.map((s) => `${s.status} × ${s.requests}`).join(", ")}`
    : "No requests in this range.";

  const columns = ["Name", "Key", "Status", "RPM", "Models", "Requests", "Errors", "Tokens", "Last used", ""];
  table("#keys", columns, keys.map((key) => {
    const s = stats.get(key.id);
    const view = el("button", "Monitor");
    view.addEventListener("click", () => {
      $("#key-filter").value = key.id;
      guard(load);
      $("#range").scrollIntoView({ behavior: "smooth" });
    });
    const actions = document.createElement("span");
    actions.append(view);
    if (!key.revoked_at) {
      const revoke = el("button", "Revoke");
      // Two clicks to revoke: it cannot be undone.
      revoke.addEventListener("click", () => {
        if (revoke.textContent === "Revoke") return (revoke.textContent = "Confirm revoke");
        guard(async () => {
          await call(`/keys/${key.id}`, { method: "DELETE" });
          await load();
        });
      });
      actions.append(" ", revoke);
    }
    return [key.name, key.key_preview, key.revoked_at ? "Revoked" : "Active", key.rpm,
      key.allowed_models.join(", ") || "all", s?.requests ?? 0, s?.errors ?? 0,
      ((s?.prompt_tokens ?? 0) + (s?.completion_tokens ?? 0)).toLocaleString(),
      key.last_used_at ? new Date(key.last_used_at).toLocaleString() : "—",
      actions];
  }));

  table("#by-model", ["Model", "Requests", "Errors", "Prompt", "Completion", "Avg ms"], usage.models.map((m) =>
    [m.model, m.requests, m.errors, m.prompt_tokens, m.completion_tokens, m.avg_latency_ms]));

  table("#recent", ["Time", "Key", "Model", "Endpoint", "Status", "Stream", "Prompt", "Completion", "ms", "First token", "Error"],
    usage.recent.map((r) => [new Date(r.created_at).toLocaleString(), r.key_name ?? "—", r.model, r.endpoint,
      r.status, r.streamed ? "yes" : "no", r.prompt_tokens ?? "—", r.completion_tokens ?? "—", r.latency_ms,
      r.ttft_ms ?? "—", r.error ?? ""]));
}

// One bar per hour or day, including the empty ones.
function chart({ series, bucket_ms: size, since }) {
  const byTime = new Map(series.map((p) => [p.time, p]));
  const max = Math.max(1, ...series.map((p) => p.requests));
  const bars = [];
  for (let time = Math.floor(since / size) * size; time <= Date.now(); time += size) {
    const point = byTime.get(time) ?? { requests: 0, errors: 0, prompt_tokens: 0, completion_tokens: 0 };
    const bar = document.createElement("div");
    bar.title = `${new Date(time).toLocaleString()}\n${point.requests} requests, ${point.errors} errors, ` +
      `${point.prompt_tokens + point.completion_tokens} tokens`;
    for (const [name, count] of [["bad", point.errors], ["ok", point.requests - point.errors]]) {
      const part = document.createElement("i");
      part.className = name;
      part.style.height = `${(count / max) * 100}%`;
      bar.append(part);
    }
    bars.push(bar);
  }
  $("#chart").replaceChildren(...bars);
}

async function exportCsv() {
  const query = new URLSearchParams({ range: $("#range").value });
  if ($("#key-filter").value) query.set("key", $("#key-filter").value);
  const response = await fetch(`/admin/api/export?${query}`, { headers: { authorization: `Bearer ${token}` } });
  if (!response.ok) throw new Error("Export failed");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(await response.blob());
  link.download = "usage.csv";
  link.click();
  URL.revokeObjectURL(link.href);
}

$("#base-url").textContent = `${location.origin}/v1`;
$("#range").addEventListener("change", () => guard(load));
$("#key-filter").addEventListener("change", () => guard(load));
$("#export").addEventListener("click", () => guard(exportCsv));
$("#refresh").addEventListener("click", () => guard(load));
$("#logout").addEventListener("click", signOut);
$("#login").addEventListener("submit", (event) => {
  event.preventDefault();
  token = $("#token").value;
  guard(async () => {
    await load();
    sessionStorage.setItem("admin-token", token);
    $("#token").value = "";
  });
});
$("#create").addEventListener("submit", (event) => {
  event.preventDefault();
  guard(async () => {
    const models = $("#models").value.split(",").map((m) => m.trim()).filter(Boolean);
    const { key } = await call("/keys", {
      method: "POST",
      body: JSON.stringify({
        name: $("#name").value,
        rpm: $("#rpm").value ? Number($("#rpm").value) : undefined,
        allowed_models: models,
      }),
    });
    $("#new-key code").textContent = key;
    $("#new-key").hidden = false;
    event.target.reset();
    await load();
  });
});

if (token) guard(load);

import { Boxes } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { ApiKey, Billing, Usage } from "../api";
import { BillingPanel } from "../BillingPanel";
import { ModelName } from "../providers";
import { RouteMap } from "../RouteMap";
import { compact, Count, Empty, neurons, num, Table } from "../ui";

const ms = (v: number) => `${num(v)} ms`;
const percent = (v: number) => `${(v / 10).toFixed(1)}%`;

/** One point per hour or day, including the empty ones. */
function buckets({ series, bucket_ms: size, since }: Usage) {
  const byTime = new Map(series.map((p) => [p.time, p]));
  const out = [];
  for (let time = Math.floor(since / size) * size; time <= Date.now(); time += size) {
    const p = byTime.get(time);
    const date = new Date(time);
    out.push({
      label: size < 86_400_000
        ? date.toLocaleTimeString([], { hour: "numeric" })
        : date.toLocaleDateString([], { month: "short", day: "numeric" }),
      Succeeded: (p?.requests ?? 0) - (p?.errors ?? 0),
      Failed: p?.errors ?? 0,
      Tokens: (p?.prompt_tokens ?? 0) + (p?.completion_tokens ?? 0),
      Neurons: Math.round(p?.neurons ?? 0),
    });
  }
  return out;
}

function Chart({ title, data, bars }: { title: string; data: object[]; bars: { key: string; color: string }[] }) {
  return (
    <section className="panel p-4">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-semibold">{title}</h2>
        {bars.length > 1 && (
          <ul className="flex gap-4 text-xs text-muted">
            {bars.map((b) => (
              <li key={b.key} className="flex items-center gap-1.5">
                <span className="size-2.5 rounded-sm" style={{ background: b.color }} />{b.key}
              </li>
            ))}
          </ul>
        )}
      </div>
      <ResponsiveContainer width="100%" height={220}>
        <BarChart data={data} margin={{ left: -12 }}>
          <CartesianGrid vertical={false} stroke="var(--line)" />
          <XAxis dataKey="label" tickLine={false} axisLine={false} minTickGap={24} tick={{ fill: "var(--muted)", fontSize: 11 }} />
          <YAxis tickLine={false} axisLine={false} allowDecimals={false} tickFormatter={compact} tick={{ fill: "var(--muted)", fontSize: 11 }} />
          <Tooltip cursor={{ fill: "var(--line)", opacity: 0.5 }}
            contentStyle={{ background: "var(--panel)", border: "1px solid var(--line)", borderRadius: 8, fontSize: 12 }}
            itemStyle={{ color: "var(--ink)" }} />
          {bars.map((b, i) => (
            <Bar key={b.key} dataKey={b.key} stackId="a" fill={b.color} stroke="var(--panel)" strokeWidth={1}
              radius={i === bars.length - 1 ? [4, 4, 0, 0] : 0} />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </section>
  );
}

export function Overview({ usage, keys, billing, onKey }: { usage: Usage; keys: ApiKey[]; billing: Billing | null; onKey: (id: string) => void }) {
  const t = usage.totals;
  const data = buckets(usage);
  const success = t.requests ? Math.round((1 - t.errors / t.requests) * 1000) : 0;
  const tokens = t.prompt_tokens + t.completion_tokens;
  const stats = [
    { label: "Requests", value: t.requests, note: `${num(t.errors)} failed, ${num(t.rate_limited)} rate limited` },
    { label: "Success rate", value: success, format: percent, note: usage.statuses.map((s) => `${s.status}: ${num(s.requests)}`).join(", ") || "No requests yet" },
    { label: "Tokens", value: tokens, format: compact, note: `${compact(t.prompt_tokens)} in, ${compact(t.completion_tokens)} out` },
    { label: "Neurons", value: Math.round(t.neurons), format: compact, note: "Estimated, Workers AI only" },
    { label: "p95 latency", value: t.p95_latency_ms, format: ms, note: `${ms(t.avg_latency_ms)} average, first token ${t.avg_ttft_ms == null ? "not measured" : ms(t.avg_ttft_ms)}` },
  ];
  const busiest = Math.max(1, ...usage.models.map((m) => m.requests));

  return (
    <div className="space-y-4">
      <section className="panel grid divide-line max-lg:grid-cols-2 lg:grid-cols-5 lg:divide-x">
        {stats.map((s) => (
          <div key={s.label} className="p-4">
            <p className="text-sm text-muted">{s.label}</p>
            <p className="mt-1 text-3xl font-semibold tracking-tight"><Count value={s.value} format={s.format} /></p>
            <p className="mt-1 text-xs text-muted">{s.note}</p>
          </div>
        ))}
      </section>

      {billing && <BillingPanel billing={billing} />}

      <section className="panel">
        <h2 className="p-4 font-semibold">Traffic routes</h2>
        <RouteMap flows={usage.flows} keys={keys} onKey={onKey} />
      </section>

      <div className="grid gap-4 xl:grid-cols-3">
        <Chart title="Requests" data={data} bars={[{ key: "Succeeded", color: "var(--accent)" }, { key: "Failed", color: "var(--bad)" }]} />
        <Chart title="Tokens" data={data} bars={[{ key: "Tokens", color: "var(--accent)" }]} />
        <Chart title="Neurons" data={data} bars={[{ key: "Neurons", color: "var(--accent)" }]} />
      </div>

      <section className="panel">
        <h2 className="p-4 font-semibold">Models</h2>
        {usage.models.length ? (
          <Table head={["Model", "Requests", "Errors", "Tokens", "Neurons", "Avg latency"]}>
            {usage.models.map((m) => (
              <tr key={m.model}>
                <td><ModelName model={m.model} /></td>
                <td className="w-1/3 tabular-nums">
                  <span className="flex items-center gap-3">
                    <span className="w-12">{num(m.requests)}</span>
                    <span className="h-1.5 rounded-full bg-accent" style={{ width: `${(m.requests / busiest) * 70}%` }} />
                  </span>
                </td>
                <td className="tabular-nums">{num(m.errors)}</td>
                <td className="tabular-nums">{num(m.prompt_tokens + m.completion_tokens)}</td>
                <td className="tabular-nums">{m.model.startsWith("@cf/") ? neurons(m.neurons) : "—"}</td>
                <td className="tabular-nums">{ms(m.avg_latency_ms)}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty icon={Boxes} title="No models used yet">Each model shows up here after its first request, with its errors, tokens and latency.</Empty>}
      </section>
    </div>
  );
}

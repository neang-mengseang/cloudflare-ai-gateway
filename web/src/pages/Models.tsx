import { Search, SearchX } from "lucide-react";
import { motion } from "motion/react";
import { useMemo, useState } from "react";
import type { Catalog, Model } from "../api";
import { hostOf, Logo, providerOf } from "../providers";
import { CopyButton, Empty } from "../ui";

const HOSTS = ["All", "Workers AI", "AI Gateway"] as const;

export function Models({ catalog }: { catalog: Catalog }) {
  const [query, setQuery] = useState("");
  const [host, setHost] = useState<(typeof HOSTS)[number]>("All");
  const [provider, setProvider] = useState("");
  const [picked, setPicked] = useState("fast");

  const aliasOf = useMemo(() => new Map(Object.entries(catalog.aliases).map(([alias, id]) => [id, alias])), [catalog]);
  const matching = catalog.models.filter(
    (m) => (host === "All" || hostOf(m.id) === host) && `${m.id} ${aliasOf.get(m.id) ?? ""}`.toLowerCase().includes(query.toLowerCase()),
  );
  const groups = new Map<string, Model[]>();
  for (const m of matching) {
    const name = providerOf(m.id).name;
    groups.set(name, [...(groups.get(name) ?? []), m]);
  }
  const providers = [...groups].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  const shown = providers.filter(([name]) => !provider || name === provider);

  const embedding = catalog.models.find((m) => m.id === (catalog.aliases[picked] ?? picked))?.task === "embedding";
  const url = `${location.origin}/v1/${embedding ? "embeddings" : "chat/completions"}`;
  const payload = embedding ? `{"model":"${picked}","input":"Hello"}` : `{"model":"${picked}","messages":[{"role":"user","content":"Hello"}]}`;
  const snippet = `curl ${url} \\
  -H "Authorization: Bearer $GATEWAY_KEY" \\
  -H "Content-Type: application/json" \\
  -d '${payload}'`;

  const chip = "flex items-center gap-2 rounded-full border border-line bg-panel py-1.5 pl-1.5 pr-3 text-sm aria-pressed:border-accent aria-pressed:bg-accent aria-pressed:text-on-accent";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <label className="relative w-full max-w-xs">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} className="field pl-9" placeholder="Search models" aria-label="Search models" />
        </label>
        <div className="flex rounded-lg border border-line bg-panel p-0.5" role="group" aria-label="Where the model runs">
          {HOSTS.map((h) => (
            <button key={h} type="button" onClick={() => { setHost(h); setProvider(""); }} aria-pressed={host === h}
              className="rounded-md px-3 py-1.5 text-sm text-muted aria-pressed:bg-accent aria-pressed:text-on-accent">{h}</button>
          ))}
        </div>
        <p className="ml-auto flex items-center gap-2 text-xs text-muted">
          <span className={`size-2 rounded-full ${catalog.live ? "bg-accent motion-safe:animate-pulse" : "bg-bad"}`} />
          {catalog.live
            ? `${catalog.models.length} models, live from Cloudflare at ${new Date(catalog.fetched_at).toLocaleTimeString()}`
            : "Live catalog unreachable. Showing the built-in list."}
        </p>
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label="Provider">
        {providers.map(([name, models]) => (
          <button key={name} type="button" className={chip} aria-pressed={provider === name} onClick={() => setProvider(provider === name ? "" : name)}>
            <Logo model={models[0].id} size={22} />{name}<span className="text-xs opacity-60">{models.length}</span>
          </button>
        ))}
      </div>

      <div className="grid items-start gap-4 xl:grid-cols-[1fr_24rem]">
        <div className="space-y-4">
          {!shown.length && <div className="panel"><Empty icon={SearchX} title="No models match">Try a different name, or show all hosts.</Empty></div>}
          {shown.map(([name, models]) => (
            <motion.section key={name} initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="panel overflow-hidden">
              <h2 className="flex items-center gap-3 border-b border-line p-4 font-semibold">
                <Logo model={models[0].id} size={32} />{name}
                <span className="text-sm font-normal text-muted">{models.length} {models.length === 1 ? "model" : "models"}</span>
              </h2>
              <ul className="grid gap-px bg-line sm:grid-cols-2">
                {models.map((m) => {
                  const value = aliasOf.get(m.id) ?? m.id;
                  return (
                    <li key={m.id} className="bg-panel">
                      <button type="button" disabled={!m.supported} onClick={() => setPicked(value)} aria-pressed={picked === value}
                        className="h-full w-full px-4 py-3 text-left hover:bg-bg aria-pressed:bg-accent/10">
                        <span className="block break-all font-mono text-xs">{m.id.split("/").at(-1)}</span>
                        <span className="mt-1 block text-xs text-muted">
                          {hostOf(m.id)}{m.task === "embedding" && ", embeddings"}{aliasOf.has(m.id) && `, alias ${aliasOf.get(m.id)}`}
                          {!m.supported && ", not supported here"}
                        </span>
                      </button>
                    </li>
                  );
                })}
                {models.length % 2 === 1 && <li className="bg-panel max-sm:hidden" />}
              </ul>
            </motion.section>
          ))}
        </div>

        <section className="panel p-4 xl:sticky xl:top-4 max-xl:order-first">
          <h2 className="mb-1 break-all font-semibold">Call {picked}</h2>
          <p className="mb-3 text-xs text-muted">
            {(catalog.aliases[picked] ?? picked).startsWith("@cf/")
              ? "Runs on Workers AI. No provider key needed."
              : "Needs Unified Billing credits or your provider key stored in AI Gateway."}
          </p>
          <pre className="whitespace-pre-wrap break-all rounded-lg border border-line bg-rail p-4 font-mono text-xs leading-relaxed text-white">{snippet}</pre>
          <div className="mt-3 flex flex-wrap justify-between gap-2">
            <CopyButton text={picked} label="Copy model ID" />
            <CopyButton text={snippet} label="Copy command" />
          </div>
        </section>
      </div>
    </div>
  );
}

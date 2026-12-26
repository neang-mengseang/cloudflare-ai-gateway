import { Activity, KeyRound, Plus, Trash2, Waypoints } from "lucide-react";
import { motion } from "motion/react";
import { type FormEvent, useState } from "react";
import { api, type ApiKey, type Catalog, type Usage } from "../api";
import { Logo, providerOf } from "../providers";
import { ago, compact, CopyButton, Modal, num } from "../ui";

type Props = {
  keys: ApiKey[]; catalog: Catalog; usage: Usage;
  onMonitor: (id: string) => void; onChanged: () => void; onError: (e: unknown) => void;
};

function CreateKey({ catalog, open, onClose, onChanged, onError }: Pick<Props, "catalog" | "onChanged" | "onError"> & { open: boolean; onClose: () => void }) {
  const [secret, setSecret] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");

  // With hundreds of models, start with the aliases and search for the rest. Picked ones stay visible.
  const aliasOf = new Map(Object.entries(catalog.aliases).map(([alias, id]) => [id, alias]));
  const found = query
    ? catalog.models.filter((m) => m.supported && `${m.id} ${aliasOf.get(m.id) ?? ""}`.toLowerCase().includes(query.toLowerCase())).map((m) => m.id)
    : [...aliasOf.keys()];
  const options = [...new Set([...picked, ...found.slice(0, 20)])];

  const close = () => { setSecret(""); setPicked([]); setQuery(""); onClose(); };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    try {
      const rpm = String(form.get("rpm"));
      const custom = String(form.get("custom")).split(",").map((m) => m.trim()).filter(Boolean);
      const { key } = await api.createKey({ name: String(form.get("name")), rpm: rpm ? Number(rpm) : undefined, allowed_models: [...picked, ...custom] });
      setSecret(key);
      onChanged();
    } catch (error) {
      onError(error);
      close();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} title={secret ? "Key created" : "Create API key"} onClose={close}>
      {secret ? (
        <div className="space-y-4">
          <p className="text-sm text-muted">Copy it now. It is not shown again.</p>
          <code className="block break-all rounded-lg bg-bg p-3 font-mono text-sm" data-secret>{secret}</code>
          <div className="flex justify-end gap-2">
            <CopyButton text={secret} label="Copy key" />
            <button type="button" className="btn-primary" onClick={close}>Done</button>
          </div>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <label className="block text-sm font-medium">Name<input name="name" required maxLength={100} placeholder="web-app" className="field mt-1" /></label>
          <label className="block text-sm font-medium">Requests per minute<input name="rpm" type="number" min={1} placeholder="60" className="field mt-1" /></label>
          <fieldset>
            <legend className="text-sm font-medium">Allowed models</legend>
            <p className="mb-2 text-xs text-muted">Select none to allow every model, including paid ones.</p>
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} className="field mb-2"
              placeholder={`Search ${catalog.models.length} models`} aria-label="Search models to allow"
              onKeyDown={(e) => e.key === "Enter" && e.preventDefault()} />
            <div className="grid max-h-56 gap-2 overflow-y-auto sm:grid-cols-2">
              {options.map((id) => (
                <label key={id} className="flex cursor-pointer items-center gap-2 rounded-lg border border-line p-2 has-checked:border-accent has-checked:bg-accent/10">
                  <input type="checkbox" className="accent-accent" checked={picked.includes(id)}
                    onChange={(e) => setPicked(e.target.checked ? [...picked, id] : picked.filter((p) => p !== id))} />
                  <Logo model={id} size={24} />
                  <span className="truncate font-mono text-xs" title={id}>{aliasOf.get(id) ?? id.split("/").at(-1)}</span>
                </label>
              ))}
              {!options.length && <p className="text-sm text-muted">No model matches.</p>}
            </div>
          </fieldset>
          <label className="block text-sm font-medium">Other model IDs<input name="custom" placeholder="Comma-separated, optional" className="field mt-1" /></label>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn" onClick={close}>Cancel</button>
            <button className="btn-primary" disabled={busy}>Create key</button>
          </div>
        </form>
      )}
    </Modal>
  );
}

/** First visit: show what a key is for and the way to a first request. */
function NoKeys({ catalog, onCreate }: { catalog: Catalog; onCreate: () => void }) {
  // One logo per provider is enough to show what a key unlocks.
  const logos = [...new Map(Object.values(catalog.aliases).map((id) => [providerOf(id).name, id])).values()];
  const steps = [
    { title: "Create a key", text: "Name it after the app that will use it, and limit its models and rate." },
    { title: "Copy it once", text: "Only a hash is stored, so the full key is shown a single time." },
    { title: "Send a request", text: <>Point any OpenAI SDK at <code className="break-all font-mono text-xs text-ink">{location.origin}/v1</code>.</> },
  ];
  const node = "grid size-14 shrink-0 place-items-center rounded-2xl border border-line";

  return (
    <motion.section initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="panel overflow-hidden">
      <div className="flex flex-col items-center px-6 pb-10 pt-14 text-center">
        <div className="mb-8 flex w-full max-w-sm items-center" aria-hidden="true">
          <span className={node}><KeyRound size={22} /></span>
          <Wire />
          <span className={`${node} bg-accent text-on-accent`}><Waypoints size={22} /></span>
          <Wire />
          <span className="flex shrink-0 -space-x-2">{logos.slice(0, 4).map((id) => <Logo key={id} model={id} size={34} />)}</span>
        </div>
        <h2 className="text-2xl font-semibold tracking-tight">Create your first API key</h2>
        <p className="mt-2 max-w-md text-sm text-muted">One key reaches every model on this gateway, and you see exactly what it used.</p>
        <button type="button" className="btn-primary mt-6 px-5 py-2.5" onClick={onCreate}><Plus size={16} />Create API key</button>
      </div>
      <ol className="grid divide-line border-t border-line max-md:divide-y md:grid-cols-3 md:divide-x">
        {steps.map((step, i) => (
          <li key={step.title} className="flex gap-3 p-5">
            <span className="grid size-6 shrink-0 place-items-center rounded-full border border-line text-xs font-semibold">{i + 1}</span>
            <div>
              <p className="text-sm font-semibold">{step.title}</p>
              <p className="mt-1 text-sm text-muted">{step.text}</p>
            </div>
          </li>
        ))}
      </ol>
    </motion.section>
  );
}

function Wire() {
  return (
    <svg className="h-2 min-w-6 flex-1 text-muted" viewBox="0 0 100 8" preserveAspectRatio="none">
      <path d="M0 4H100" className="flow" stroke="currentColor" strokeWidth={2.5} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function Keys({ keys, catalog, usage, onMonitor, onChanged, onError }: Props) {
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState<ApiKey | null>(null);
  const stats = new Map(usage.keys.map((s) => [s.key_id, s]));

  return (
    <div className="space-y-4">
      {keys.length ? (
        <div className="flex justify-end">
          <button type="button" className="btn-primary" onClick={() => setCreating(true)}><Plus size={16} />Create API key</button>
        </div>
      ) : <NoKeys catalog={catalog} onCreate={() => setCreating(true)} />}
      <ul className="space-y-3">
        {keys.map((key) => {
          const s = stats.get(key.id);
          return (
            <motion.li layout key={key.id} className={`panel flex flex-wrap items-center gap-x-5 gap-y-3 p-4 ${key.revoked_at ? "opacity-60" : ""}`}>
              <div className="flex min-w-40 flex-1 items-center gap-3">
                <span className="grid size-10 place-items-center rounded-lg bg-accent/10 text-accent"><KeyRound size={18} /></span>
                <div>
                  <p className="font-semibold">{key.name}{key.revoked_at && <span className="ml-2 text-xs font-medium text-bad">Revoked</span>}</p>
                  <p className="font-mono text-xs text-muted">{key.key_preview}</p>
                  {key.owner && <p className="text-xs text-muted">by {key.owner}</p>}
                </div>
              </div>
              <div className="flex w-28 -space-x-1.5">
                {key.allowed_models.length
                  ? key.allowed_models.slice(0, 5).map((m) => <Logo key={m} model={m} size={26} />)
                  : <span className="text-sm text-muted">All models</span>}
              </div>
              <dl className="grid grid-cols-2 gap-x-5 gap-y-2 text-sm sm:grid-cols-5 [&_dt]:text-xs [&_dt]:text-muted">
                <div><dt>Requests</dt><dd>{num(s?.requests ?? 0)}</dd></div>
                <div><dt>Errors</dt><dd>{num(s?.errors ?? 0)}</dd></div>
                <div><dt>Tokens</dt><dd>{compact((s?.prompt_tokens ?? 0) + (s?.completion_tokens ?? 0))}</dd></div>
                <div><dt>Neurons</dt><dd>{compact(Math.round(s?.neurons ?? 0))}</dd></div>
                <div className="w-24"><dt>Last used</dt><dd>{ago(key.last_used_at)}</dd></div>
              </dl>
              <div className="flex gap-2">
                <button type="button" className="btn" onClick={() => onMonitor(key.id)}><Activity size={15} />Monitor</button>
                <button type="button" className="btn text-bad" disabled={!!key.revoked_at} onClick={() => setRevoking(key)} aria-label={`Revoke ${key.name}`}><Trash2 size={15} /></button>
              </div>
            </motion.li>
          );
        })}
      </ul>

      <CreateKey catalog={catalog} open={creating} onClose={() => setCreating(false)} onChanged={onChanged} onError={onError} />
      <Modal open={!!revoking} title={`Revoke ${revoking?.name}?`} onClose={() => setRevoking(null)}>
        <p className="mb-4 text-sm text-muted">Apps using this key stop working immediately. This cannot be undone.</p>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" onClick={() => setRevoking(null)}>Keep key</button>
          <button type="button" className="btn-primary bg-bad text-white" onClick={async () => {
            const id = revoking!.id;
            setRevoking(null);
            try { await api.revokeKey(id); onChanged(); } catch (error) { onError(error); }
          }}>Revoke key</button>
        </div>
      </Modal>
    </div>
  );
}

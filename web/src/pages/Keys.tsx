import { Activity, KeyRound, Plus, Trash2 } from "lucide-react";
import { motion } from "motion/react";
import { type FormEvent, useState } from "react";
import { api, type ApiKey, type Model, type Usage } from "../api";
import { Logo } from "../providers";
import { ago, compact, CopyButton, Empty, Modal, num } from "../ui";

type Props = {
  keys: ApiKey[]; models: Model[]; usage: Usage;
  onMonitor: (id: string) => void; onChanged: () => void; onError: (e: unknown) => void;
};

function CreateKey({ models, open, onClose, onChanged, onError }: Pick<Props, "models" | "onChanged" | "onError"> & { open: boolean; onClose: () => void }) {
  const [secret, setSecret] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const close = () => { setSecret(""); setPicked([]); onClose(); };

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
            <div className="grid gap-2 sm:grid-cols-2">
              {models.map((m) => (
                <label key={m.id} className="flex cursor-pointer items-center gap-2 rounded-lg border border-line p-2 has-checked:border-accent has-checked:bg-accent/10">
                  <input type="checkbox" className="accent-accent" checked={picked.includes(m.id)}
                    onChange={(e) => setPicked(e.target.checked ? [...picked, m.id] : picked.filter((id) => id !== m.id))} />
                  <Logo model={m.id} size={24} />
                  <span className="truncate font-mono text-xs">{m.alias ?? m.id.split("/").at(-1)}</span>
                </label>
              ))}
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

export function Keys({ keys, models, usage, onMonitor, onChanged, onError }: Props) {
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState<ApiKey | null>(null);
  const stats = new Map(usage.keys.map((s) => [s.key_id, s]));

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <button type="button" className="btn-primary" onClick={() => setCreating(true)}><Plus size={16} />Create API key</button>
      </div>

      {!keys.length && <div className="panel"><Empty>No API keys yet. Create one to start sending requests.</Empty></div>}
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
              <dl className="grid grid-cols-2 gap-x-5 gap-y-2 text-sm sm:grid-cols-4 [&_dt]:text-xs [&_dt]:text-muted">
                <div><dt>Requests</dt><dd>{num(s?.requests ?? 0)}</dd></div>
                <div><dt>Errors</dt><dd>{num(s?.errors ?? 0)}</dd></div>
                <div><dt>Tokens</dt><dd>{compact((s?.prompt_tokens ?? 0) + (s?.completion_tokens ?? 0))}</dd></div>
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

      <CreateKey models={models} open={creating} onClose={() => setCreating(false)} onChanged={onChanged} onError={onError} />
      <Modal open={!!revoking} title={`Revoke ${revoking?.name}?`} onClose={() => setRevoking(null)}>
        <p className="mb-4 text-sm text-muted">Apps using this key stop working immediately. This cannot be undone.</p>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" onClick={() => setRevoking(null)}>Keep key</button>
          <button type="button" className="btn-primary bg-bad" onClick={async () => {
            const id = revoking!.id;
            setRevoking(null);
            try { await api.revokeKey(id); onChanged(); } catch (error) { onError(error); }
          }}>Revoke key</button>
        </div>
      </Modal>
    </div>
  );
}

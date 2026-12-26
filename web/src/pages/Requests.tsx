import { ChevronDown, CircleAlert, CircleCheck, Radio, ScrollText, SearchX } from "lucide-react";
import { Fragment, useState } from "react";
import type { RequestRow } from "../api";
import { ModelName } from "../providers";
import { Empty, neurons, num, Table } from "../ui";

function Status({ code }: { code: number }) {
  const ok = code < 400;
  const Icon = ok ? CircleCheck : CircleAlert;
  return <span className={`inline-flex items-center gap-1.5 tabular-nums ${ok ? "" : "font-medium text-bad"}`}><Icon size={15} />{code}</span>;
}

export function Requests({ rows }: { rows: RequestRow[] }) {
  const [query, setQuery] = useState("");
  const [failedOnly, setFailedOnly] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const shown = rows.filter((r) =>
    (!failedOnly || r.status >= 400) && `${r.model} ${r.key_name} ${r.status} ${r.error ?? ""}`.toLowerCase().includes(query.toLowerCase()));

  return (
    <section className="panel">
      <div className="flex flex-wrap items-center gap-3 p-4">
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} className="field max-w-xs"
          placeholder="Search model, key, status or error" aria-label="Search requests" />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-accent" checked={failedOnly} onChange={(e) => setFailedOnly(e.target.checked)} />Failed only</label>
        <p className="ml-auto text-xs text-muted">{shown.length} of the latest {rows.length}</p>
      </div>
      {!shown.length ? (
        rows.length
          ? <Empty icon={SearchX} title="No requests match">Change the search or turn off “Failed only”.</Empty>
          : <Empty icon={ScrollText} title="No requests in this range" action={<a href="#models" className="btn">See an example request</a>}>
              Calls made with your keys are listed here, including failed and rate-limited ones.
            </Empty>
      ) : (
        <Table head={["Time", "Model", "Key", "Status", "Tokens in / out", "Neurons", "Latency", ""]}>
          {shown.map((r, i) => (
            <Fragment key={`${r.created_at}-${i}`}>
              <tr className="hover:bg-bg">
                <td className="text-muted">{new Date(r.created_at).toLocaleString()}</td>
                <td><ModelName model={r.model} /></td>
                <td>{r.key_name ?? "Deleted key"}</td>
                <td><Status code={r.status} /></td>
                <td className="tabular-nums">{r.prompt_tokens == null ? "—" : num(r.prompt_tokens)} / {r.completion_tokens == null ? "—" : num(r.completion_tokens)}</td>
                <td className="tabular-nums" title={r.model.startsWith("@cf/") ? "Estimated" : "Billed in dollars, not Neurons"}>{r.neurons == null ? "—" : neurons(r.neurons)}</td>
                <td className="tabular-nums">{num(r.latency_ms)} ms {!!r.streamed && <Radio size={14} className="ml-1 inline text-accent" aria-label="Streamed" />}</td>
                <td>
                  <button type="button" onClick={() => setOpen(open === i ? null : i)} aria-expanded={open === i} aria-label="Details">
                    <ChevronDown size={16} className={`text-muted transition-transform ${open === i ? "rotate-180" : ""}`} />
                  </button>
                </td>
              </tr>
              {open === i && (
                <tr className="bg-bg">
                  <td colSpan={8}>
                    <dl className="flex flex-wrap gap-x-10 gap-y-2 text-xs [&_dt]:text-muted">
                      <div><dt>Model ID</dt><dd className="font-mono">{r.model}</dd></div>
                      <div><dt>Endpoint</dt><dd>{r.endpoint}</dd></div>
                      <div><dt>Streamed</dt><dd>{r.streamed ? "Yes" : "No"}</dd></div>
                      <div><dt>First token</dt><dd>{r.ttft_ms == null ? "Not measured" : `${num(r.ttft_ms)} ms`}</dd></div>
                      {r.error && <div><dt>Error</dt><dd className="whitespace-normal text-bad">{r.error}</dd></div>}
                    </dl>
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
        </Table>
      )}
    </section>
  );
}

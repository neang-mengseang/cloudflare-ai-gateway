import { useState } from "react";
import type { Model } from "../api";
import { hostOf, Logo, providerOf } from "../providers";
import { CopyButton } from "../ui";

export function Models({ models }: { models: Model[] }) {
  const [picked, setPicked] = useState("fast");
  const snippet = `curl ${location.origin}/v1/chat/completions \\
  -H "Authorization: Bearer $GATEWAY_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"${picked}","messages":[{"role":"user","content":"Hello"}]}'`;

  return (
    <div className="grid items-start gap-4 xl:grid-cols-[1fr_26rem]">
      <ul className="panel overflow-hidden divide-y divide-line">
        {models.map((m) => {
          const name = m.alias ?? m.id;
          return (
            <li key={m.id}>
              <button type="button" onClick={() => setPicked(name)} aria-pressed={picked === name}
                className="flex w-full items-center gap-3 p-4 text-left hover:bg-bg aria-pressed:bg-accent/10">
                <Logo model={m.id} size={40} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-mono text-sm">{name}</span>
                  <span className="block truncate text-xs text-muted">{providerOf(m.id).name} on {hostOf(m.id)}{m.alias && `, ${m.id}`}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {/* The embeddings alias has its own endpoint, so the sample stays on chat models. */}
      <section className="panel sticky top-4 p-4">
        <h2 className="mb-3 font-semibold">Call {picked === "embed" ? "a chat model" : picked}</h2>
        <pre className="whitespace-pre-wrap break-all rounded-lg bg-rail p-4 font-mono text-xs leading-relaxed text-white">{picked === "embed" ? snippet.replace('"model":"embed"', '"model":"fast"') : snippet}</pre>
        <div className="mt-3 flex justify-between gap-2">
          <CopyButton text={`${location.origin}/v1`} label="Copy base URL" />
          <CopyButton text={snippet} label="Copy command" />
        </div>
      </section>
    </div>
  );
}

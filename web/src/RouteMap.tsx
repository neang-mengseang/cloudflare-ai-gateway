/** Where traffic goes: API keys on the left, the gateway in the middle, providers on the right. */
import { Waypoints } from "lucide-react";
import { motion } from "motion/react";
import type { ApiKey, Usage } from "./api";
import { Logo, providerOf } from "./providers";
import { compact, Empty } from "./ui";

type Node = { id: string; label: string; requests: number; model?: string };

/** Keeps the five busiest entries and folds the rest into one. */
function top(totals: Map<string, Node>) {
  const sorted = [...totals.values()].sort((a, b) => b.requests - a.requests);
  if (sorted.length <= 5) return sorted;
  const rest = sorted.slice(4);
  return [...sorted.slice(0, 4), { id: "other", label: `${rest.length} more`, requests: rest.reduce((n, r) => n + r.requests, 0) }];
}

const HEIGHT = 300;
const y = (index: number, count: number) => ((index + 0.5) * HEIGHT) / count;

export function RouteMap({ flows, keys, onKey }: { flows: Usage["flows"]; keys: ApiKey[]; onKey: (id: string) => void }) {
  const left = new Map<string, Node>();
  const right = new Map<string, Node>();
  const add = (map: Map<string, Node>, id: string, node: Omit<Node, "id" | "requests">, requests: number) =>
    map.set(id, { id, ...node, requests: (map.get(id)?.requests ?? 0) + requests });

  for (const flow of flows) {
    add(left, flow.key_id, { label: keys.find((k) => k.id === flow.key_id)?.name ?? "Deleted key" }, flow.requests);
    // Rejected before the model was known.
    if (!flow.model.startsWith("(")) add(right, providerOf(flow.model).name, { label: providerOf(flow.model).name, model: flow.model }, flow.requests);
  }
  if (!left.size) return (
    <Empty icon={Waypoints} title="No traffic in this range" action={<a href="#keys" className="btn">Go to API keys</a>}>
      Send a request with one of your keys and its route to the provider appears here.
    </Empty>
  );

  const sources = top(left);
  const targets = top(right);
  const max = Math.max(...sources.map((n) => n.requests), ...targets.map((n) => n.requests));

  const route = (d: string, node: Node, index: number) => (
    <g key={node.id}>
      <motion.path d={d} fill="none" stroke="var(--accent)" strokeOpacity={0.22} strokeLinecap="round"
        strokeWidth={2 + (node.requests / max) * 16}
        initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.7, delay: index * 0.06 }} />
      <path d={d} className="flow" fill="none" stroke="var(--accent)" strokeWidth={2.5} vectorEffect="non-scaling-stroke" />
    </g>
  );

  const column = (nodes: Node[], side: "left" | "right") => (
    <ul className="relative z-10" style={{ height: HEIGHT }}>
      {nodes.map((node, i) => {
        const clickable = side === "left" && node.id !== "other";
        const content = (
          <>
            {node.model && <Logo model={node.model} />}
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium">{node.label}</span>
              <span className="block text-xs text-muted">{compact(node.requests)} requests</span>
            </span>
          </>
        );
        const style = "flex w-full items-center gap-2.5 rounded-lg border border-line bg-panel px-3 py-1.5 text-left";
        return (
          <li key={node.id} className="absolute inset-x-0 -translate-y-1/2" style={{ top: y(i, nodes.length) }}>
            {clickable
              ? <button type="button" className={`${style} hover:border-accent`} onClick={() => onKey(node.id)}>{content}</button>
              : <div className={style}>{content}</div>}
          </li>
        );
      })}
    </ul>
  );

  return (
    <div className="grid grid-cols-2 gap-x-3 px-4 pb-4 sm:grid-cols-[minmax(7rem,12rem)_1fr_minmax(7rem,12rem)] sm:gap-x-0">
      {column(sources, "left")}
      <div className="relative max-sm:hidden" style={{ height: HEIGHT }}>
        <svg viewBox={`0 0 600 ${HEIGHT}`} preserveAspectRatio="none" className="size-full" aria-hidden="true">
          {sources.map((n, i) => route(`M0 ${y(i, sources.length)} C160 ${y(i, sources.length)} 160 150 300 150`, n, i))}
          {targets.map((n, i) => route(`M300 150 C440 150 440 ${y(i, targets.length)} 600 ${y(i, targets.length)}`, n, i))}
        </svg>
        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent px-4 py-2 text-sm font-semibold text-on-accent">Gateway</div>
      </div>
      {column(targets, "right")}
    </div>
  );
}

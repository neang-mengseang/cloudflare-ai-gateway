import { motion } from "motion/react";
import type { Billing } from "./api";
import { ModelName } from "./providers";
import { num } from "./ui";

const usd = (value: number) => Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(value);

function until(time: number) {
  const minutes = Math.max(0, Math.round((time - Date.now()) / 60_000));
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

export function BillingPanel({ billing: { free, account } }: { billing: Billing }) {
  const share = free.used / free.limit;
  const warn = share >= 0.8;

  return (
    <section className="panel grid divide-line max-lg:divide-y lg:grid-cols-[2fr_1fr_1fr] lg:divide-x">
      <div className="p-4">
        <p className="text-sm text-muted">Workers AI free allowance today</p>
        <p className="mt-1 text-3xl font-semibold tracking-tight">
          {num(Math.round(free.used))}<span className="text-base font-normal text-muted"> of {num(free.limit)} Neurons</span>
        </p>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-line" role="meter" aria-label="Free Neurons used today"
          aria-valuemin={0} aria-valuemax={free.limit} aria-valuenow={Math.min(free.limit, Math.round(free.used))}>
          <motion.div className={`h-full rounded-full ${warn ? "bg-bad" : "bg-accent"}`}
            initial={{ width: 0 }} animate={{ width: `${Math.min(100, share * 100)}%` }} />
        </div>
        <p className={`mt-2 text-xs ${warn ? "text-bad" : "text-muted"}`}>
          {share >= 1 ? "Allowance used up. " : warn ? "Nearly used up. " : `${num(Math.round(free.limit - free.used))} left. `}
          Resets in {until(free.resets_at)} (00:00 UTC).
        </p>
        <p className="mt-1 text-xs text-muted">
          Estimated from this gateway's token counts; other apps on your account use the same allowance.
          {free.unestimated > 0 && ` ${num(free.unestimated)} requests could not be estimated.`}
        </p>
      </div>

      {!account.configured ? (
        <div className="p-4 lg:col-span-2">
          <p className="text-sm font-semibold">Show AI Gateway credits and spend</p>
          <p className="mt-1 text-sm text-muted">
            Add an API token with AI Gateway Read and Account Analytics Read, then your account ID:
          </p>
          <pre className="mt-2 whitespace-pre-wrap break-all rounded-lg border border-line bg-bg p-3 font-mono text-xs">
            {"npx wrangler secret put CF_API_TOKEN\nnpx wrangler secret put CF_ACCOUNT_ID"}
          </pre>
        </div>
      ) : (
        <>
          <div className="p-4">
            <p className="text-sm text-muted">AI Gateway credits</p>
            {account.credits.data == null
              ? <p className="mt-2 text-sm text-bad">{account.credits.error}</p>
              : <p className={`mt-1 text-3xl font-semibold tracking-tight ${account.credits.data <= 0 ? "text-bad" : ""}`}>{usd(account.credits.data)}</p>}
            <p className="mt-1 text-xs text-muted">Prepaid balance for Unified Billing.</p>
          </div>
          <div className="p-4">
            <p className="text-sm text-muted">Gateway spend, last 30 days</p>
            {!account.spend.data ? <p className="mt-2 text-sm text-bad">{account.spend.error}</p> : (
              <>
                <p className="mt-1 text-3xl font-semibold tracking-tight">{usd(account.spend.data.total)}</p>
                <ul className="mt-2 space-y-2">
                  {account.spend.data.models.map((m) => (
                    <li key={`${m.provider}/${m.model}`} className="flex items-center justify-between gap-3 text-xs">
                      <ModelName model={m.model} /><span>{usd(m.cost)}</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-xs text-muted">Cloudflare's estimate, all gateways on the account.</p>
              </>
            )}
          </div>
        </>
      )}
    </section>
  );
}

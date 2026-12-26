import { Boxes, Download, KeyRound, LayoutDashboard, LogOut, Moon, RefreshCw, ScrollText, Sun } from "lucide-react";
import { motion } from "motion/react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { api, type ApiKey, clearToken, getToken, type Model, type Range, setToken, Unauthorized, type Usage } from "./api";
import { Keys } from "./pages/Keys";
import { Models } from "./pages/Models";
import { Overview } from "./pages/Overview";
import { Requests } from "./pages/Requests";

const PAGES = {
  overview: { title: "Overview", icon: LayoutDashboard },
  keys: { title: "API keys", icon: KeyRound },
  requests: { title: "Requests", icon: ScrollText },
  models: { title: "Models", icon: Boxes },
};
type Page = keyof typeof PAGES;

const pageFromHash = (): Page => {
  const hash = location.hash.slice(1);
  return Object.hasOwn(PAGES, hash) ? (hash as Page) : "overview";
};

const DISCLAIMER = "Community open-source template. Not affiliated with Cloudflare, Inc.";

function useTheme() {
  const [theme, setTheme] = useState(() => localStorage.getItem("theme") ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("theme", theme);
  }, [theme]);
  return [theme, () => setTheme(theme === "dark" ? "light" : "dark")] as const;
}

function Login({ error, onSubmit }: { error: string; onSubmit: (token: string) => void }) {
  return (
    <main className="grid min-h-screen place-items-center bg-rail p-4">
      <motion.form initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="panel w-full max-w-sm space-y-4 p-7"
        onSubmit={(e: FormEvent<HTMLFormElement>) => {
          e.preventDefault();
          onSubmit(String(new FormData(e.currentTarget).get("token")));
        }}>
        <img src="/favicon.svg" alt="" className="size-11" />
        <div>
          <h1 className="text-xl font-semibold">Cloudflare AI Gateway</h1>
          <p className="mt-1 text-xs text-muted">{DISCLAIMER}</p>
        </div>
        {error && <p role="alert" className="text-sm text-bad">{error}</p>}
        <label className="block text-sm font-medium">Admin token<input name="token" type="password" required autoComplete="current-password" className="field mt-1" /></label>
        <button className="btn-primary w-full">Sign in</button>
      </motion.form>
    </main>
  );
}

type Data = { usage: Usage; all: Usage; keys: ApiKey[]; models: Model[] };

export function App() {
  const [signedIn, setSignedIn] = useState(() => !!getToken());
  const [page, setPage] = useState(pageFromHash);
  const [range, setRange] = useState<Range>("24h");
  const [key, setKey] = useState("");
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [version, setVersion] = useState(0);
  const [theme, toggleTheme] = useTheme();

  const signOut = useCallback(() => {
    clearToken();
    setSignedIn(false);
    setData(null);
    setKey("");
  }, []);

  const fail = useCallback((cause: unknown) => {
    if (cause instanceof Unauthorized) signOut();
    setError(cause instanceof Error ? cause.message : String(cause));
  }, [signOut]);

  useEffect(() => {
    const onHash = () => setPage(pageFromHash());
    addEventListener("hashchange", onHash);
    return () => removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    if (!signedIn) return;
    // Ignore responses that arrive after the filters have changed again.
    let stale = false;
    setLoading(true);
    const all = api.usage(range);
    Promise.all([all, key ? api.usage(range, key) : all, api.keys(), api.models()])
      .then(([all, usage, keys, models]) => {
        if (stale) return;
        setData({ all, usage, keys, models });
        setError("");
      })
      .catch((cause) => !stale && fail(cause))
      .finally(() => !stale && setLoading(false));
    return () => { stale = true; };
  }, [signedIn, range, key, version, fail]);

  if (!signedIn) {
    return <Login error={error} onSubmit={(token) => { setToken(token); setError(""); setSignedIn(true); }} />;
  }

  const refresh = () => setVersion((v) => v + 1);
  const monitor = (id: string) => { setKey(id); location.hash = "overview"; };
  const filtered = page === "overview" || page === "requests";

  return (
    <div className="min-h-screen md:grid md:grid-cols-[15rem_1fr]">
      <aside className="bg-rail text-white">
        <div className="flex flex-col gap-6 p-4 md:sticky md:top-0 md:h-screen">
        <p className="flex items-center gap-2.5 font-semibold leading-tight">
          <img src="/favicon.svg" alt="" className="size-8" />Cloudflare<br />AI Gateway
        </p>
        <nav className="grid grid-cols-4 gap-1 md:flex md:flex-col">
          {Object.entries(PAGES).map(([id, { title, icon: Icon }]) => (
            <a key={id} href={`#${id}`} aria-current={page === id ? "page" : undefined}
              className="relative flex items-center gap-3 whitespace-nowrap rounded-lg px-3 py-2 text-sm max-md:flex-col max-md:gap-1 max-md:px-1 max-md:text-xs text-white/65 hover:text-white aria-[current]:text-white">
              {page === id && <motion.span layoutId="nav" className="absolute inset-0 rounded-lg bg-white/12" />}
              <Icon size={17} className="relative" /><span className="relative">{title}</span>
            </a>
          ))}
        </nav>
        <div className="mt-auto space-y-3 max-md:hidden">
          <div className="flex gap-2">
            <button type="button" onClick={toggleTheme} className="rounded-lg p-2 text-white/65 hover:bg-white/10 hover:text-white" aria-label="Switch theme">
              {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
            </button>
            <button type="button" onClick={signOut} className="flex items-center gap-2 rounded-lg p-2 text-sm text-white/65 hover:bg-white/10 hover:text-white"><LogOut size={17} />Sign out</button>
          </div>
          <p className="text-xs text-white/45">{DISCLAIMER}</p>
        </div>
      </div>
      </aside>

      <main className="min-w-0 p-4 md:p-6">
        <header className="mb-5 flex flex-wrap items-center gap-3">
          <h1 className="mr-auto text-2xl font-semibold tracking-tight">{PAGES[page].title}</h1>
          {filtered && data && (
            <>
              <select value={key} onChange={(e) => setKey(e.target.value)} className="field w-auto max-w-52" aria-label="API key">
                <option value="">All keys</option>
                {data.keys.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
              </select>
              <div className="flex rounded-lg border border-line bg-panel p-0.5" role="group" aria-label="Time range">
                {(["24h", "7d", "30d"] as const).map((r) => (
                  <button key={r} type="button" onClick={() => setRange(r)} aria-pressed={range === r}
                    className="rounded-md px-3 py-1.5 text-sm text-muted aria-pressed:bg-accent aria-pressed:text-white">{r}</button>
                ))}
              </div>
              <button type="button" className="btn" onClick={() => api.exportCsv(range, key).catch(fail)}><Download size={15} />Export CSV</button>
            </>
          )}
          <button type="button" className="btn" onClick={refresh} aria-label="Refresh"><RefreshCw size={16} className={loading ? "animate-spin" : ""} /></button>
          <button type="button" className="btn md:hidden" onClick={signOut} aria-label="Sign out"><LogOut size={16} /></button>
        </header>

        {error && <p role="alert" className="panel mb-4 border-bad p-3 text-sm text-bad">{error}</p>}
        {!data ? <p className="text-sm text-muted">{loading ? "Loading usage…" : "Nothing to show. Refresh to try again."}</p> : (
          <>
            {page === "overview" && <Overview usage={data.usage} keys={data.keys} onKey={setKey} />}
            {page === "keys" && <Keys keys={data.keys} models={data.models} usage={data.all} onMonitor={monitor} onChanged={refresh} onError={fail} />}
            {page === "requests" && <Requests key={`${range}${key}`} rows={data.usage.recent} />}
            {page === "models" && <Models models={data.models} />}
          </>
        )}
      </main>
    </div>
  );
}

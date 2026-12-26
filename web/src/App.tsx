import { Boxes, Download, KeyRound, LayoutDashboard, LockKeyhole, LogOut, Moon, RefreshCw, ScrollText, Sun, Users as UsersIcon } from "lucide-react";
import { motion } from "motion/react";
import { useCallback, useEffect, useState } from "react";
import { api, type ApiKey, type Billing, clearToken, getToken, type Catalog, type Range, Unauthorized, type Usage, type User } from "./api";
import { ChangePassword } from "./Account";
import { DISCLAIMER, Login } from "./Login";
import { Users } from "./pages/Users";
import { Keys } from "./pages/Keys";
import { Models } from "./pages/Models";
import { Overview } from "./pages/Overview";
import { Requests } from "./pages/Requests";

const PAGES = {
  overview: { title: "Overview", icon: LayoutDashboard },
  keys: { title: "API keys", icon: KeyRound },
  requests: { title: "Requests", icon: ScrollText },
  models: { title: "Models", icon: Boxes },
  users: { title: "Users", icon: UsersIcon },
};
type Page = keyof typeof PAGES;

const pageFromHash = (): Page => {
  const hash = location.hash.slice(1);
  return Object.hasOwn(PAGES, hash) ? (hash as Page) : "overview";
};

function useTheme() {
  const [theme, setTheme] = useState(() => localStorage.getItem("theme") ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("theme", theme);
  }, [theme]);
  return [theme, () => setTheme(theme === "dark" ? "light" : "dark")] as const;
}

type Data = { usage: Usage; all: Usage; keys: ApiKey[]; catalog: Catalog; me: User };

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
  const [changing, setChanging] = useState(false);
  const [billing, setBilling] = useState<Billing | null>(null);

  const signOut = useCallback(() => {
    clearToken();
    setBilling(null);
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
    Promise.all([all, key ? api.usage(range, key) : all, api.keys(), api.models(), api.me()])
      .then(([all, usage, keys, catalog, me]) => {
        if (stale) return;
        setData({ all, usage, keys, catalog, me });
        setError("");
      })
      .catch((cause) => !stale && fail(cause))
      .finally(() => !stale && setLoading(false));
    return () => { stale = true; };
  }, [signedIn, range, key, version, fail]);

  const admin = data?.me.role === "admin";
  useEffect(() => {
    if (admin) api.billing().then(setBilling).catch(fail);
  }, [admin, version, data?.usage, fail]);

  if (!signedIn) {
    return <Login notice={error} onSignedIn={() => { setError(""); setSignedIn(true); }} />;
  }

  const isAdmin = data?.me.role === "admin";
  const shown = page === "users" && !isAdmin ? "overview" : page;
  const pages = Object.entries(PAGES).filter(([id]) => id !== "users" || isAdmin);
  const logout = () => { api.logout().catch(() => {}).finally(() => { setError(""); signOut(); }); };

  const refresh = () => setVersion((v) => v + 1);
  const monitor = (id: string) => { setKey(id); location.hash = "overview"; };
  const filtered = shown === "overview" || shown === "requests";

  return (
    <div className="min-h-screen md:grid md:grid-cols-[15rem_1fr]">
      <aside className="bg-rail text-white">
        <div className="flex flex-col gap-6 p-4 md:sticky md:top-0 md:h-screen">
        <p className="flex items-center gap-2.5 font-semibold leading-tight">
          <img src="/favicon.svg" alt="" className="rounded-lg ring-1 ring-white/20 size-8" />Cloudflare<br />AI Gateway
        </p>
        <nav className="grid grid-flow-col auto-cols-fr gap-1 md:flex md:flex-col">
          {pages.map(([id, { title, icon: Icon }]) => (
            <a key={id} href={`#${id}`} aria-current={shown === id ? "page" : undefined}
              className="relative flex items-center gap-3 whitespace-nowrap rounded-lg px-3 py-2 text-sm max-md:flex-col max-md:gap-1 max-md:px-1 max-md:text-xs text-white/65 hover:text-white aria-[current]:text-white">
              {shown === id && <motion.span layoutId="nav" className="absolute inset-0 rounded-lg bg-white/12" />}
              <Icon size={17} className="relative" /><span className="relative">{title}</span>
            </a>
          ))}
        </nav>
        <div className="mt-auto space-y-3 max-md:hidden">
          {data && <p className="truncate px-2 text-sm font-medium">{data.me.username}<span className="ml-2 text-xs text-white/50">{data.me.is_owner ? "Platform admin" : data.me.role}</span></p>}
          <div className="flex gap-2">
            <button type="button" onClick={toggleTheme} className="rounded-lg p-2 text-white/65 hover:bg-white/10 hover:text-white" aria-label="Switch theme">
              {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
            </button>
            <button type="button" onClick={() => setChanging(true)} className="rounded-lg p-2 text-white/65 hover:bg-white/10 hover:text-white" aria-label="Change password"><LockKeyhole size={17} /></button>
            <button type="button" onClick={logout} className="flex items-center gap-2 rounded-lg p-2 text-sm text-white/65 hover:bg-white/10 hover:text-white"><LogOut size={17} />Sign out</button>
          </div>
          <p className="text-xs text-white/45">{DISCLAIMER}</p>
        </div>
      </div>
      </aside>

      <main className="min-w-0 p-4 md:p-6">
        <header className="mb-5 flex flex-wrap items-center gap-3">
          <h1 className="mr-auto text-2xl font-semibold tracking-tight">{PAGES[shown].title}</h1>
          {filtered && data && (
            <>
              <select value={key} onChange={(e) => setKey(e.target.value)} className="field w-auto max-w-52" aria-label="API key">
                <option value="">All keys</option>
                {data.keys.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
              </select>
              <div className="flex rounded-lg border border-line bg-panel p-0.5" role="group" aria-label="Time range">
                {(["24h", "7d", "30d"] as const).map((r) => (
                  <button key={r} type="button" onClick={() => setRange(r)} aria-pressed={range === r}
                    className="rounded-md px-3 py-1.5 text-sm text-muted aria-pressed:bg-accent aria-pressed:text-on-accent">{r}</button>
                ))}
              </div>
              <button type="button" className="btn" onClick={() => api.exportCsv(range, key).catch(fail)}><Download size={15} />Export CSV</button>
            </>
          )}
          <button type="button" className="btn" onClick={refresh} aria-label="Refresh"><RefreshCw size={16} className={loading ? "animate-spin" : ""} /></button>
          <button type="button" className="btn md:hidden" onClick={() => setChanging(true)} aria-label="Change password"><LockKeyhole size={16} /></button>
          <button type="button" className="btn md:hidden" onClick={logout} aria-label="Sign out"><LogOut size={16} /></button>
        </header>

        {error && <p role="alert" className="panel mb-4 border-bad p-3 text-sm text-bad">{error}</p>}
        {!data ? <p className="text-sm text-muted">{loading ? "Loading usage…" : "Nothing to show. Refresh to try again."}</p> : (
          <>
            {shown === "overview" && <Overview usage={data.usage} keys={data.keys} billing={billing} onKey={setKey} />}
            {shown === "keys" && <Keys keys={data.keys} catalog={data.catalog} usage={data.all} onMonitor={monitor} onChanged={refresh} onError={fail} />}
            {shown === "requests" && <Requests key={`${range}${key}`} rows={data.usage.recent} />}
            {shown === "models" && <Models catalog={data.catalog} />}
            {shown === "users" && <Users me={data.me} version={version} onError={fail} />}
          </>
        )}
        <ChangePassword open={changing} onClose={() => setChanging(false)} />
      </main>
    </div>
  );
}

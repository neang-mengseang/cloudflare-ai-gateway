import { motion } from "motion/react";
import { type FormEvent, useEffect, useState } from "react";
import { api, setToken } from "./api";

export const DISCLAIMER = "Community open-source template. Not affiliated with Cloudflare, Inc.";

/** First visit creates the platform admin; every later visit is a sign-in. */
export function Login({ notice, onSignedIn }: { notice: string; onSignedIn: () => void }) {
  const [setup, setSetup] = useState<boolean | null>(null);
  const [error, setError] = useState(notice);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.status().then((s) => setSetup(s.needs_setup)).catch((e: Error) => setError(e.message));
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (setup && form.get("password") !== form.get("confirm")) return setError("The passwords do not match.");
    setBusy(true);
    try {
      const { token } = await api.signIn(setup ? "setup" : "login", String(form.get("username")), String(form.get("password")));
      setToken(token);
      onSignedIn();
    } catch (cause) {
      setError((cause as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="grid min-h-screen place-items-center bg-rail p-4">
      <motion.form initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="panel w-full max-w-sm space-y-4 p-7" onSubmit={submit}>
        <img src="/favicon.svg" alt="" className="rounded-lg ring-1 ring-white/20 size-11" />
        <div>
          <h1 className="text-xl font-semibold">{setup ? "Create the platform admin" : "Cloudflare AI Gateway"}</h1>
          <p className="mt-1 text-xs text-muted">{setup ? "This first account controls the gateway and its users." : DISCLAIMER}</p>
        </div>
        {error && <p role="alert" className="text-sm text-bad">{error}</p>}
        <label className="block text-sm font-medium">Username<input name="username" required minLength={3} maxLength={32} autoComplete="username" className="field mt-1" /></label>
        <label className="block text-sm font-medium">Password
          <input name="password" type="password" required minLength={setup ? 10 : 1} autoComplete={setup ? "new-password" : "current-password"} className="field mt-1" />
        </label>
        {setup && (
          <label className="block text-sm font-medium">Repeat password<input name="confirm" type="password" required autoComplete="new-password" className="field mt-1" /></label>
        )}
        <button className="btn-primary w-full" disabled={busy || setup === null}>{setup ? "Create account" : "Sign in"}</button>
      </motion.form>
    </main>
  );
}

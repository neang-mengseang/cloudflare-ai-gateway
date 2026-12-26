import { KeyRound, Plus, ShieldCheck, UserRound } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { api, type ManagedUser, type Role, type User } from "../api";
import { Modal, Table } from "../ui";

export function Users({ me, version, onError }: { me: User; version: number; onError: (e: unknown) => void }) {
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [creating, setCreating] = useState(false);
  const [resetting, setResetting] = useState<ManagedUser | null>(null);
  const [formError, setFormError] = useState("");

  const load = useCallback(() => api.users().then(setUsers).catch(onError), [onError]);
  useEffect(() => { void load(); }, [load, version]);

  const change = (id: string, input: Parameters<typeof api.updateUser>[1]) => api.updateUser(id, input).then(load).catch(onError);
  const close = () => { setCreating(false); setResetting(null); setFormError(""); };

  /** Shows problems such as a taken username inside the dialog. */
  const submit = (action: (form: FormData) => Promise<unknown>) => (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    action(new FormData(event.currentTarget)).then(() => { close(); return load(); }).catch((e: Error) => setFormError(e.message));
  };

  const passwordField = (label: string) => (
    <label className="block text-sm font-medium">{label}<input name="password" type="password" required minLength={10} autoComplete="new-password" className="field mt-1" /></label>
  );
  const buttons = (label: string) => (
    <>
      {formError && <p role="alert" className="text-sm text-bad">{formError}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" className="btn" onClick={close}>Cancel</button>
        <button className="btn-primary">{label}</button>
      </div>
    </>
  );

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <button type="button" className="btn-primary" onClick={() => setCreating(true)}><Plus size={16} />Add user</button>
      </div>
      <section className="panel">
        <Table head={["User", "Role", "Active keys", "Status", "Added", ""]}>
          {users.map((u) => {
            // The platform admin and your own account are changed elsewhere.
            const locked = !!u.is_owner || u.id === me.id;
            const Icon = u.role === "admin" ? ShieldCheck : UserRound;
            return (
              <tr key={u.id} className={u.disabled_at ? "text-muted" : ""}>
                <td><span className="flex items-center gap-2.5 font-medium"><Icon size={17} className="text-accent" />{u.username}{u.id === me.id && <span className="text-xs text-muted">you</span>}</span></td>
                <td>
                  {locked ? (u.is_owner ? "Platform admin" : "Admin") : (
                    <select className="field w-auto py-1" value={u.role} aria-label={`Role of ${u.username}`} onChange={(e) => change(u.id, { role: e.target.value as Role })}>
                      <option value="member">Member</option>
                      <option value="admin">Admin</option>
                    </select>
                  )}
                </td>
                <td className="tabular-nums">{u.active_keys}</td>
                <td>{u.disabled_at ? "Disabled" : "Active"}</td>
                <td>{new Date(u.created_at).toLocaleDateString()}</td>
                <td>
                  {!locked && (
                    <span className="flex justify-end gap-2">
                      <button type="button" className="btn" onClick={() => setResetting(u)}><KeyRound size={15} />Reset password</button>
                      <button type="button" className={`btn w-24 ${u.disabled_at ? "" : "text-bad"}`} onClick={() => change(u.id, { disabled: !u.disabled_at })}>
                        {u.disabled_at ? "Enable" : "Disable"}
                      </button>
                    </span>
                  )}
                </td>
              </tr>
            );
          })}
        </Table>
      </section>
      <p className="text-xs text-muted">Members manage only their own keys and usage. Disabling a user signs them out and stops their API keys until you enable them again.</p>

      <Modal open={creating} title="Add user" onClose={close}>
        <form className="space-y-4" onSubmit={submit((f) => api.createUser({ username: String(f.get("username")), password: String(f.get("password")), role: f.get("role") as Role }))}>
          <label className="block text-sm font-medium">Username<input name="username" required minLength={3} maxLength={32} autoComplete="off" className="field mt-1" /></label>
          {passwordField("Temporary password")}
          <label className="block text-sm font-medium">Role
            <select name="role" className="field mt-1"><option value="member">Member</option><option value="admin">Admin</option></select>
          </label>
          {buttons("Add user")}
        </form>
      </Modal>
      <Modal open={!!resetting} title={`Reset password for ${resetting?.username}`} onClose={close}>
        <form className="space-y-4" onSubmit={submit((f) => api.updateUser(resetting!.id, { password: String(f.get("password")) }))}>
          {passwordField("New password")}
          {buttons("Reset password")}
        </form>
      </Modal>
    </div>
  );
}

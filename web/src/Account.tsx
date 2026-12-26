import { type FormEvent, useState } from "react";
import { api, setToken } from "./api";
import { Modal } from "./ui";

export function ChangePassword({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [message, setMessage] = useState("");
  const close = () => { setMessage(""); onClose(); };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      const { token } = await api.changePassword(String(form.get("current")), String(form.get("next")));
      setToken(token);
      close();
    } catch (cause) {
      setMessage((cause as Error).message);
    }
  }

  return (
    <Modal open={open} title="Change password" onClose={close}>
      <form className="space-y-4" onSubmit={submit}>
        <label className="block text-sm font-medium">Current password<input name="current" type="password" required autoComplete="current-password" className="field mt-1" /></label>
        <label className="block text-sm font-medium">New password<input name="next" type="password" required minLength={10} autoComplete="new-password" className="field mt-1" /></label>
        {message && <p role="alert" className="text-sm text-bad">{message}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" onClick={close}>Cancel</button>
          <button className="btn-primary">Change password</button>
        </div>
      </form>
    </Modal>
  );
}

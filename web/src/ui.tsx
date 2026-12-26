import { Check, Copy, type LucideIcon, X } from "lucide-react";
import { AnimatePresence, animate, motion } from "motion/react";
import { type ReactNode, useEffect, useRef, useState } from "react";

export const num = (value: number) => value.toLocaleString();
export const compact = (value: number) => Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(value);

/** Workers AI Neurons; small requests keep a decimal so they do not read as zero. */
export const neurons = (value: number) =>
  value > 0 && value < 10 ? value.toFixed(value < 0.1 ? 3 : 1) : Math.round(value).toLocaleString();

export function ago(time: number | null) {
  if (!time) return "Never";
  const seconds = Math.max(0, (Date.now() - time) / 1000);
  if (seconds < 60) return "Just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} h ago`;
  return `${Math.floor(seconds / 86400)} d ago`;
}

/** Counts from the previous value to the new one, so a filter change is visible. */
export function Count({ value, format = num }: { value: number; format?: (v: number) => string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const from = useRef(0);
  useEffect(() => {
    const show = (v: number) => ref.current && (ref.current.textContent = format(Math.round(v)));
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      show(value);
      from.current = value;
      return;
    }
    const controls = animate(from.current, value, { duration: 0.6, ease: "easeOut", onUpdate: show });
    from.current = value;
    return () => controls.stop();
  }, [value, format]);
  return <span ref={ref} />;
}

export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button type="button" className="btn" onClick={async () => {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }}>
      {copied ? <Check size={15} /> : <Copy size={15} />}
      {copied ? "Copied" : label}
    </button>
  );
}

export function Modal({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (open) ref.current?.showModal();
  }, [open]);
  return (
    <AnimatePresence>
      {open && (
        // A native dialog gives focus trapping and Escape handling for free.
        <dialog ref={ref} onCancel={(e) => { e.preventDefault(); onClose(); }}
          className="m-auto w-[min(32rem,calc(100vw-2rem))] bg-transparent p-0 text-ink backdrop:bg-black/50">
          <motion.div className="panel max-h-[85vh] overflow-y-auto p-6"
            initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.96 }}>
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-semibold">{title}</h2>
              <button type="button" className="rounded p-1 text-muted hover:text-ink" onClick={onClose} aria-label="Close"><X size={18} /></button>
            </div>
            {children}
          </motion.div>
        </dialog>
      )}
    </AnimatePresence>
  );
}

export function Empty({ icon: Icon, title, children, action }: { icon: LucideIcon; title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center">
      <span className="mb-4 grid size-12 place-items-center rounded-full border border-dashed border-muted/50 text-muted"><Icon size={20} /></span>
      <p className="font-semibold">{title}</p>
      <p className="mt-1 max-w-sm text-sm text-muted">{children}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function Table({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm [&_td]:whitespace-nowrap [&_td]:border-t [&_td]:border-line [&_td]:px-4 [&_td]:py-2.5">
        <thead className="text-xs text-muted">
          <tr>{head.map((h, i) => <th key={i} className="px-4 py-2.5 font-medium">{h}</th>)}</tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

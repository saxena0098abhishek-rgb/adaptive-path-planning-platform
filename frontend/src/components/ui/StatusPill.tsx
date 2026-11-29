type Props = {
  label: string;
  tone?: "ok" | "warn" | "danger" | "neutral";
};

export function StatusPill({ label, tone = "neutral" }: Props) {
  const styles = {
    ok: "bg-emerald-500/20 text-emerald-300",
    warn: "bg-amber-500/20 text-amber-300",
    danger: "bg-red-500/20 text-red-300",
    neutral: "bg-slate-500/20 text-slate-300",
  }[tone];
  return <span className={`rounded-full px-3 py-1 text-xs ${styles}`}>{label}</span>;
}

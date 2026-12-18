import Link from "next/link";

export const BRAND_COLOUR: Record<string, string> = { ber: "#4F7BE8", tre: "#3E9886", tca: "#B08D57" };
export const BRAND_SHORT: Record<string, string> = { ber: "Ber Mitchell", tre: "Real Estate", tca: "Capital" };

const STATUS_STYLE: Record<string, string> = {
  awaiting_approval: "bg-amber-500/15 text-amber-300",
  revision_requested: "bg-orange-500/15 text-orange-300",
  approved: "bg-emerald-500/15 text-emerald-300",
  scheduled: "bg-sky-500/15 text-sky-300",
  published: "bg-slate-500/20 text-slate-200",
  rejected: "bg-rose-500/15 text-rose-300",
  failed: "bg-rose-500/25 text-rose-200",
};

export function StatusBadge({ status }: { status: string }) {
  return (
    <span className={`rounded px-2 py-0.5 text-xs whitespace-nowrap ${STATUS_STYLE[status] ?? "bg-slate-700/40 text-slate-300"}`}>
      {status.replace(/_/g, " ")}
    </span>
  );
}

export function BrandDot({ brand }: { brand: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-slate-300 whitespace-nowrap">
      <span className="h-2 w-2 rounded-full" style={{ background: BRAND_COLOUR[brand] }} />
      {BRAND_SHORT[brand] ?? brand}
    </span>
  );
}

export function Nav() {
  const links = [["/", "Overview"], ["/queue", "Approvals"], ["/calendar", "Calendar"], ["/knowledge", "Knowledge"], ["/analytics", "Analytics"], ["/leads", "Leads"], ["/reports", "Reports"]];
  return (
    <nav className="border-b border-slate-800">
      <div className="mx-auto max-w-6xl px-6 h-14 flex items-center gap-8">
        <span className="text-sm tracking-[0.3em] text-[#C9A96E]">TOTALITY</span>
        {links.map(([href, label]) => (
          <Link key={href} href={href} className="text-sm text-slate-300 hover:text-white">{label}</Link>
        ))}
      </div>
    </nav>
  );
}

export function dubaiTime(iso: string | null, withTime = true): string {
  if (!iso) return "Not scheduled";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Dubai", weekday: "short", day: "numeric", month: "short",
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
  }).format(new Date(iso));
}

export function Loading() {
  return <p className="text-slate-500 text-sm">Loading…</p>;
}

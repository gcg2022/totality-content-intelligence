import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { listItems } from "@/lib/db/content";
import { BRAND_COLOUR, Loading, Nav } from "@/components/ui";

export default function Calendar({ searchParams }: PageProps<"/calendar">) {
  return (
    <>
      <Nav />
      <main className="mx-auto max-w-6xl px-6 py-10">
        <Suspense fallback={<Loading />}><CalendarData searchParams={searchParams} /></Suspense>
      </main>
    </>
  );
}

const DAY = 86_400_000;
function currentDubaiMonth(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dubai", year: "numeric", month: "2-digit" }).format(new Date());
}

const dubaiDate = (iso: string) => new Date(new Date(iso).getTime() + 4 * 3600_000).toISOString().slice(0, 10);

async function CalendarData({ searchParams }: { searchParams: PageProps<"/calendar">["searchParams"] }) {
  await connection();
  const sp = await searchParams;
  const month = typeof sp.month === "string" && /^\d{4}-\d{2}$/.test(sp.month) ? sp.month : currentDubaiMonth();
  const [y, m] = month.split("-").map(Number);
  const first = Date.UTC(y, m - 1, 1);
  const next = Date.UTC(y, m, 1);
  const items = await listItems({ from: new Date(first - 4 * 3600_000).toISOString(), to: new Date(next - 4 * 3600_000).toISOString() });
  const shown = items.filter((i) => i.status !== "rejected");
  const byDay = new Map<string, typeof shown>();
  for (const i of shown) {
    const d = dubaiDate(i.scheduled_for!);
    byDay.set(d, [...(byDay.get(d) ?? []), i]);
  }
  const lead = (new Date(first).getUTCDay() + 6) % 7; // Monday first
  const days = Math.round((next - first) / DAY);
  const cells = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, k) => new Date(first + k * DAY).toISOString().slice(0, 10))];
  const label = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(first));
  const shift = (d: number) => new Date(Date.UTC(y, m - 1 + d, 1)).toISOString().slice(0, 7);

  return (
    <div>
      <div className="flex items-center gap-4 mb-6">
        <h1 className="text-2xl font-semibold">{label}</h1>
        <Link className="text-sm text-slate-400" href={`/calendar?month=${shift(-1)}`}>Previous</Link>
        <Link className="text-sm text-slate-400" href={`/calendar?month=${shift(1)}`}>Next</Link>
        <span className="ml-auto text-xs text-slate-400">{shown.length} items · Dubai time</span>
      </div>
      <div className="grid grid-cols-7 gap-2 text-xs">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <div key={d} className="text-slate-500 px-1">{d}</div>)}
        {cells.map((d, k) => (
          <div key={k} className={`min-h-28 rounded-md border p-1.5 ${d ? "border-slate-800" : "border-transparent"}`}>
            {d && <p className="text-slate-500 mb-1">{Number(d.slice(8))}</p>}
            {d && (byDay.get(d) ?? []).map((i) => (
              <Link key={i.id} href={`/content/${i.id}`} title={i.working_title}
                className="block truncate rounded px-1.5 py-0.5 mb-1 text-[11px] text-white"
                style={{ background: BRAND_COLOUR[i.brand] + (i.status === "approved" || i.status === "scheduled" ? "" : "99") }}>
                {i.working_title}
              </Link>
            ))}
          </div>
        ))}
      </div>
      <p className="text-xs text-slate-500 mt-4">Solid colour: approved or scheduled. Faded: still in production or waiting for you.</p>
    </div>
  );
}

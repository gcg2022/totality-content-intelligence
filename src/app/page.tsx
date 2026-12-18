import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { listItems, publishingPaused } from "@/lib/db/content";
import { loadRegistry } from "@/lib/config";
import { togglePause } from "./actions";
import { BrandDot, dubaiTime, Loading, Nav, StatusBadge } from "@/components/ui";

export default function Overview() {
  return (
    <>
      <Nav />
      <main className="mx-auto max-w-6xl px-6 py-10">
        <Suspense fallback={<Loading />}><OverviewData /></Suspense>
      </main>
    </>
  );
}

async function OverviewData() {
  await connection();
  const [items, paused] = await Promise.all([listItems(), publishingPaused()]);
  const registry = loadRegistry();
  const count = (s: string) => items.filter((i) => i.status === s).length;
  const waiting = items.filter((i) => i.status === "awaiting_approval").slice(0, 8);
  const upcoming = items.filter((i) => ["approved", "scheduled"].includes(i.status)).slice(0, 8);
  const tiles: [string, number][] = [
    ["Planned", items.filter((i) => !["rejected", "published", "performance_review"].includes(i.status)).length],
    ["Awaiting approval", count("awaiting_approval")],
    ["Scheduled", count("scheduled")],
    ["Published", count("published") + count("performance_review")],
  ];

  return (
    <div className="space-y-10">
      <div className="flex items-start justify-between gap-6">
        <div>
          <h1 className="text-2xl font-semibold">Overview</h1>
          <p className="text-slate-400 text-sm mt-1">
            Publishing mode: {process.env.PUBLISHING_MODE === "live" ? "live" : "simulated (nothing reaches LinkedIn)"} ·
            Source registry: {registry.status}
          </p>
        </div>
        <form action={togglePause}>
          <input type="hidden" name="paused" value={String(!paused)} />
          <button className={`rounded-md px-4 py-2 text-sm font-semibold ${paused ? "bg-emerald-600" : "bg-rose-700"}`}>
            {paused ? "Resume publishing" : "Pause all publishing"}
          </button>
        </form>
      </div>
      {paused && <p className="rounded-md bg-rose-900/40 border border-rose-700 px-4 py-3 text-sm">Publishing is paused. Nothing will go out until you resume.</p>}

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {tiles.map(([label, n]) => (
          <div key={label} className="rounded-lg border border-slate-800 p-5">
            <p className="text-sm text-slate-400">{label}</p>
            <p className="text-3xl font-semibold mt-2 tabular-nums">{n}</p>
          </div>
        ))}
      </div>

      <div className="grid md:grid-cols-2 gap-8">
        <ItemList title="Waiting for you" items={waiting} empty="Nothing waiting for approval." />
        <ItemList title="Coming up" items={upcoming} empty="Nothing approved or scheduled yet." />
      </div>
    </div>
  );
}

function ItemList({ title, items, empty }: { title: string; items: Awaited<ReturnType<typeof listItems>>; empty: string }) {
  return (
    <section>
      <h2 className="font-semibold mb-3">{title}</h2>
      {items.length === 0 ? <p className="text-sm text-slate-500">{empty}</p> : (
        <ul className="divide-y divide-slate-800">
          {items.map((i) => (
            <li key={i.id} className="py-3">
              <Link href={`/content/${i.id}`} className="block hover:bg-slate-900/50 -mx-2 px-2 rounded">
                <div className="flex items-center gap-3"><BrandDot brand={i.brand} /><StatusBadge status={i.status} />
                  <span className="text-xs text-slate-500 ml-auto">{dubaiTime(i.scheduled_for)}</span></div>
                <p className="mt-1 text-sm">{i.working_title}</p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

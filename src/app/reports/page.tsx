import { Suspense } from "react";
import { connection } from "next/server";
import { listReports } from "@/lib/workflows/reports";
import { runReport } from "../actions";
import { Loading, Nav } from "@/components/ui";

export default function Reports() {
  return (
    <>
      <Nav />
      <main className="mx-auto max-w-4xl px-6 py-10 space-y-10">
        <section>
          <h1 className="text-2xl font-semibold">Reports</h1>
          <p className="text-sm text-slate-400 mt-1 mb-4">
            Weekly on Sunday at 08:30, monthly on the 1st. Every number is counted from the database; the text is written from those numbers only and is
            thrown away if it contains a number that is not in the data.
          </p>
          <form action={runReport} className="flex gap-3">
            <select name="kind" className="rounded-md bg-slate-900 border border-slate-700 px-3 py-2 text-sm"><option value="weekly">Last week</option><option value="monthly">Last month</option></select>
            <button className="rounded-md border border-slate-600 px-4 py-2 text-sm">Build now</button>
          </form>
        </section>
        <Suspense fallback={<Loading />}><ReportList /></Suspense>
      </main>
    </>
  );
}

async function ReportList() {
  await connection();
  const reports = await listReports();
  if (!reports.length) return <p className="text-sm text-slate-500">No reports yet.</p>;
  return (
    <div className="space-y-10">
      {reports.map((r) => (
        <article key={r.id} className="space-y-3">
          <h2 className="font-semibold">{r.kind === "weekly" ? "Week" : "Month"} from {r.period_start} to {r.period_end} (end not included)</h2>
          {r.narrative ? <div className="whitespace-pre-wrap text-sm leading-relaxed">{r.narrative}</div>
            : <p className="text-sm text-amber-300">Numbers only: the written summary could not be produced (no AI key yet, budget reached, or it failed the number check).</p>}
          <details className="text-xs text-slate-400"><summary className="cursor-pointer">The numbers</summary>
            <pre className="mt-2 overflow-x-auto">{JSON.stringify(r.data, null, 2)}</pre>
          </details>
        </article>
      ))}
    </div>
  );
}

import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { listItems, type BrandSlug } from "@/lib/db/content";
import type { Status } from "@/lib/content/lifecycle";
import { approveMany } from "../actions";
import { BrandDot, dubaiTime, Loading, Nav, StatusBadge } from "@/components/ui";

export default function Queue({ searchParams }: PageProps<"/queue">) {
  return (
    <>
      <Nav />
      <main className="mx-auto max-w-6xl px-6 py-10">
        <h1 className="text-2xl font-semibold mb-6">Approvals</h1>
        <Suspense fallback={<Loading />}><QueueData searchParams={searchParams} /></Suspense>
      </main>
    </>
  );
}

const FILTERS: [string, Status[]][] = [
  ["Waiting for you", ["awaiting_approval"]],
  ["Needs revision", ["revision_requested"]],
  ["Approved and scheduled", ["approved", "scheduled"]],
  ["In production", ["idea", "researching", "drafting", "fact_checking", "creative_production"]],
];

async function QueueData({ searchParams }: { searchParams: PageProps<"/queue">["searchParams"] }) {
  await connection();
  const sp = await searchParams;
  const f = Number(sp.f ?? 0);
  const brand = typeof sp.brand === "string" ? (sp.brand as BrandSlug) : undefined;
  const items = await listItems({ status: FILTERS[f]?.[1] ?? FILTERS[0][1], brand });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2 text-sm">
        {FILTERS.map(([label], idx) => (
          <Link key={label} href={`/queue?f=${idx}${brand ? `&brand=${brand}` : ""}`}
            className={`rounded-full px-3 py-1 border ${idx === f ? "border-[#C9A96E] text-[#C9A96E]" : "border-slate-700 text-slate-300"}`}>{label}</Link>
        ))}
        <span className="mx-2 text-slate-600">|</span>
        {(["ber", "tre", "tca"] as const).map((b) => (
          <Link key={b} href={`/queue?f=${f}${brand === b ? "" : `&brand=${b}`}`}
            className={`rounded-full px-3 py-1 border ${brand === b ? "border-slate-300" : "border-slate-700"}`}><BrandDot brand={b} /></Link>
        ))}
      </div>

      {items.length === 0 ? <p className="text-slate-500 text-sm">Nothing here.</p> : (
        <form action={approveMany}>
          <table className="w-full text-sm">
            <thead className="text-left text-slate-400">
              <tr><th className="py-2 w-8" /><th>Code</th><th>Account</th><th>Title</th><th>When (Dubai)</th><th>Status</th><th>Checks</th></tr>
            </thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.id} className="border-t border-slate-800">
                  <td className="py-3">{i.status === "awaiting_approval" && i.blocking_checks === 0 && <input type="checkbox" name="ids" value={i.id} />}</td>
                  <td className="font-mono text-xs text-slate-400">{i.content_code}</td>
                  <td><BrandDot brand={i.brand} /></td>
                  <td><Link className="hover:underline" href={`/content/${i.id}`}>{i.working_title}</Link>
                    <span className="block text-xs text-slate-500">{i.format} · {i.category.replace(/_/g, " ")}</span></td>
                  <td className="text-slate-300 whitespace-nowrap">{dubaiTime(i.scheduled_for)}</td>
                  <td><StatusBadge status={i.status} /></td>
                  <td>{i.blocking_checks > 0 ? <span className="text-rose-300 text-xs">{i.blocking_checks} blocking</span> : <span className="text-slate-500 text-xs">clear</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {f === 0 && <button className="mt-6 rounded-md bg-[#C9A96E] text-[#0E1A24] font-semibold px-4 py-2 text-sm">Approve selected</button>}
          {f === 0 && <p className="text-xs text-slate-500 mt-2">Only items with no blocking checks can be selected. Approval covers the exact text and images shown; any later edit comes back here.</p>}
        </form>
      )}
    </div>
  );
}

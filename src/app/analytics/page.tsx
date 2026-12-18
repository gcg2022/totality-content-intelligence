import { Suspense } from "react";
import { connection } from "next/server";
import { q, workspaceId } from "@/lib/db";
import { brandStats, topPosts } from "@/lib/workflows/analytics";
import { importAnalytics } from "../actions";
import { BRAND_SHORT, BrandDot, Loading, Nav } from "@/components/ui";

const input = "rounded-md bg-slate-900 border border-slate-700 px-3 py-2 text-sm";

export default function Analytics() {
  return (
    <>
      <Nav />
      <main className="mx-auto max-w-6xl px-6 py-10 space-y-12">
        <section>
          <h1 className="text-2xl font-semibold">LinkedIn analytics</h1>
          <p className="text-sm text-slate-400 mt-1 mb-6">
            Numbers here come only from the exports you upload. On LinkedIn: Analytics, choose the period, Export. Upload the .xlsx as it is.
            The same post imported twice is updated, not counted twice.
          </p>
          <form action={importAnalytics} className="flex flex-wrap items-end gap-3">
            <label className="text-sm space-y-1 block">Account
              <select name="brand" required className={`${input} block`}>
                <option value="ber">Ber Mitchell</option><option value="tre">Totality Real Estate</option><option value="tca">Totality Capital Advisory</option>
              </select>
            </label>
            <input type="file" name="file" accept=".xlsx,.csv" required className="text-sm" />
            <button className="rounded-md border border-slate-600 px-4 py-2 text-sm">Import</button>
          </form>
        </section>
        <Suspense fallback={<Loading />}><AnalyticsData /></Suspense>
      </main>
    </>
  );
}

async function AnalyticsData() {
  await connection();
  const ws = await workspaceId();
  const [stats, top, imports] = await Promise.all([
    brandStats("2000-01-01", "2100-01-01"),
    topPosts("2000-01-01", "2100-01-01", 10),
    q<{ created_at: string; detail: { file: string; brand: string; posts: number; days: number; sheets: { name: string; kind: string; ignored: string[] }[] } }>(
      "select created_at, detail from audit_log where workspace_id = $1 and action = 'analytics.import' order by created_at desc limit 5", [ws],
    ),
  ]);
  return (
    <>
      <section>
        <h2 className="font-semibold mb-3">All imported posts</h2>
        <table className="w-full text-sm">
          <thead className="text-left text-slate-400"><tr><th className="py-2">Account</th><th>Posts</th><th>Period</th><th>Median impressions</th><th>Engagement rate</th><th>Followers (latest)</th></tr></thead>
          <tbody>
            {stats.map((s) => (
              <tr key={s.brand} className="border-t border-slate-800">
                <td className="py-2"><BrandDot brand={s.brand} /> {BRAND_SHORT[s.brand]}</td>
                <td>{s.posts}</td>
                <td>{s.firstPost ? `${s.firstPost} to ${s.lastPost}` : "No export yet"}</td>
                <td>{s.medianImpressions ?? "n/a"}</td>
                <td>{s.engagementRatePct === null ? "n/a" : `${s.engagementRatePct}%`}</td>
                <td>{s.latestFollowers === null ? "n/a" : `${s.latestFollowers} (${s.latestFollowersDay})`}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-xs text-slate-500 mt-2">Engagement rate: reactions, comments and reposts divided by impressions, over posts that have both.</p>
      </section>
      <section>
        <h2 className="font-semibold mb-3">Top posts by impressions</h2>
        {top.length === 0 ? <p className="text-sm text-slate-500">Nothing imported yet.</p> : (
          <ul className="space-y-3 text-sm">
            {top.map((p) => (
              <li key={p.post_url} className="flex gap-4">
                <span className="w-24 shrink-0 text-slate-400">{p.posted_at}</span>
                <span className="w-24 shrink-0 font-semibold">{p.impressions}</span>
                <a href={p.post_url} target="_blank" rel="noreferrer" className="hover:underline"><BrandDot brand={p.brand} /> {p.post_text ?? p.post_url}</a>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section>
        <h2 className="font-semibold mb-3">Recent imports</h2>
        {imports.length === 0 ? <p className="text-sm text-slate-500">None yet.</p> : (
          <ul className="space-y-3 text-sm">
            {imports.map((i, n) => (
              <li key={n}>
                <span className="text-slate-400">{new Date(i.created_at).toLocaleString("en-GB", { timeZone: "Asia/Dubai" })}</span>{" "}
                {i.detail.file} ({BRAND_SHORT[i.detail.brand]}): {i.detail.posts} posts, {i.detail.days} days.
                <span className="block text-xs text-slate-500">{i.detail.sheets.map((s) => `${s.name}: ${s.kind}${s.ignored.length ? ` (ignored columns: ${s.ignored.join(", ")})` : ""}`).join(" · ")}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

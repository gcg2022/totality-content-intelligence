import { loadBrands, loadRegistry } from "@/lib/config";
import { SCHEDULE, TIMEZONE } from "@/worker/schedule";

const BRAND_COLOUR: Record<string, string> = { ber: "#4F7BE8", tre: "#3E9886", tca: "#B08D57" };
const TIER_LABEL: Record<string, string> = {
  "1": "Official and primary",
  "2": "Institutional research",
  "3": "News (event detection)",
  "4": "Signals only",
  internal: "Internal",
};

export default function Home() {
  const brands = loadBrands();
  const registry = loadRegistry();
  const byTier = Object.entries(
    registry.sources.reduce<Record<string, number>>((acc, s) => ({ ...acc, [s.tier]: (acc[s.tier] ?? 0) + 1 }), {}),
  );

  return (
    <main className="mx-auto max-w-5xl px-6 py-12 space-y-12">
      <header>
        <p className="text-sm tracking-[0.3em] text-[#C9A96E]">TOTALITY</p>
        <h1 className="text-3xl font-semibold mt-1">Content Intelligence</h1>
        <p className="text-slate-400 mt-2">
          Foundation build. Configuration below is read live from the repository. No content, analytics or
          publishing yet; LinkedIn publishing is simulated until API approval.
        </p>
      </header>

      <section>
        <h2 className="text-lg font-semibold mb-4">Brands</h2>
        <div className="grid gap-4 md:grid-cols-3">
          {brands.map((b) => (
            <div key={b.slug} className="rounded-lg border border-slate-700 p-5" style={{ borderTopColor: BRAND_COLOUR[b.slug], borderTopWidth: 4 }}>
              <h3 className="font-semibold">{b.name}</h3>
              <p className="text-sm text-slate-400 mt-1">{b.kind === "personal" ? "Personal profile" : "Company page"}</p>
              <p className="text-sm mt-3">
                {b.cadence_start.posts_per_week} posts a week, {b.cadence_start.articles_per_month} articles a month
              </p>
              <p className="text-sm text-slate-400 mt-2">Goal: {b.conversion_goal}</p>
            </div>
          ))}
        </div>
      </section>

      <section>
        <h2 className="text-lg font-semibold mb-1">Source registry</h2>
        <p className="text-sm text-slate-400 mb-4">
          {registry.sources.length} sources, status: {registry.status === "draft" ? "draft, awaiting agreement" : "agreed"}
        </p>
        <table className="w-full text-sm">
          <tbody>
            {byTier.map(([tier, n]) => (
              <tr key={tier} className="border-b border-slate-800">
                <td className="py-2">{TIER_LABEL[tier]}</td>
                <td className="py-2 text-right tabular-nums">{n}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section>
        <h2 className="text-lg font-semibold mb-4">Operating schedule ({TIMEZONE})</h2>
        <ul className="space-y-2 text-sm">
          {SCHEDULE.map((j) => (
            <li key={j.name} className="flex gap-4">
              <code className="text-[#C9A96E] w-32 shrink-0">{j.cron}</code>
              <span>{j.description}</span>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}

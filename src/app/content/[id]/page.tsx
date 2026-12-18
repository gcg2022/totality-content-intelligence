import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import * as content from "@/lib/db/content";
import { approveItem, rejectItem, requestRevision, rescheduleItem, saveEdit, scheduleItem, uploadImage } from "../../actions";
import { BrandDot, dubaiTime, Loading, Nav, StatusBadge } from "@/components/ui";

export default function Studio({ params }: PageProps<"/content/[id]">) {
  return (
    <>
      <Nav />
      <main className="mx-auto max-w-6xl px-6 py-10">
        <Suspense fallback={<Loading />}><StudioData params={params} /></Suspense>
      </main>
    </>
  );
}

const UUID = /^[0-9a-f-]{36}$/;

async function StudioData({ params }: { params: PageProps<"/content/[id]">["params"] }) {
  await connection();
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const item = await content.getItem(id).catch(() => null);
  if (!item) notFound();
  const [checks, citations, versions, approvals, assets] = await Promise.all([
    content.getChecks(id), content.getCitations(id), content.getVersions(id), content.getApprovals(id), content.getAssets(id),
  ]);
  const dubaiLocal = item.scheduled_for
    ? new Date(new Date(item.scheduled_for).getTime() + 4 * 3600_000).toISOString().slice(0, 16) : "";
  const blocked = checks.some((c) => c.severity === "blocking");
  const approvedAsIs = !!item.approved_version_hash && item.approved_version_hash === item.current_hash;

  return (
    <div className="grid lg:grid-cols-[1fr_340px] gap-10">
      <div className="space-y-8">
        <header>
          <div className="flex items-center gap-3 text-sm">
            <span className="font-mono text-xs text-slate-400">{item.content_code}</span>
            <BrandDot brand={item.brand} /><StatusBadge status={item.status} />
            {approvedAsIs && <span className="text-xs text-emerald-300">approved as shown</span>}
          </div>
          <h1 className="text-2xl font-semibold mt-2">{item.working_title}</h1>
          <p className="text-sm text-slate-400 mt-1">{item.format} · {item.category.replace(/_/g, " ")} · {dubaiTime(item.scheduled_for)}</p>
        </header>

        <section className="rounded-lg bg-white text-slate-900 p-5 max-w-xl">
          <p className="text-sm font-semibold">{item.brand_name}</p>
          <p className="text-xs text-slate-500 mb-3">Preview, as it will read on LinkedIn</p>
          {item.headline && <p className="font-semibold mb-2">{item.headline}</p>}
          <div className="whitespace-pre-wrap text-[15px] leading-relaxed">{item.body ?? "No draft yet."}</div>
          {assets.map((a) => (
            // eslint-disable-next-line @next/next/no-img-element -- private, auth-guarded asset route
            <img key={a.id} src={`/assets/${a.id}`} alt={a.alt_text ?? ""} className="mt-4 w-full rounded border border-slate-200" />
          ))}
          {assets.length === 0 && ["image", "multi_image", "document", "video"].includes(item.format) && (
            <p className="mt-4 text-sm text-amber-700">No visual attached yet. This {item.format} post cannot be approved without one.</p>
          )}
          {assets.some((a) => a.ai_generated) && <p className="mt-2 text-xs text-slate-500">Contains an AI-generated image.</p>}
        </section>

        {item.format !== "article" && item.format !== "newsletter" && (
          <section>
            <h2 className="font-semibold mb-3">{assets.length ? "Replace image" : "Add image"}</h2>
            <form action={uploadImage} className="flex flex-wrap items-center gap-3 text-sm">
              <input type="hidden" name="id" value={item.id} />
              <input type="file" name="image" accept=".png,.jpg,.jpeg,.webp" required />
              <input name="alt" placeholder="Describe the image for screen readers" className="flex-1 min-w-60 rounded-md bg-slate-900 border border-slate-700 px-3 py-2" />
              <button className="rounded-md border border-slate-600 px-4 py-2">Upload</button>
            </form>
            <p className="text-xs text-slate-500 mt-2">A new image is a new version, so an approved post comes back for approval.</p>
          </section>
        )}

        <section>
          <h2 className="font-semibold mb-3">Edit</h2>
          <form action={saveEdit} className="space-y-3">
            <input type="hidden" name="id" value={item.id} />
            {item.format === "article" && (
              <input name="headline" defaultValue={item.headline ?? ""} placeholder="Headline"
                className="w-full rounded-md bg-slate-900 border border-slate-700 px-3 py-2" />
            )}
            <textarea name="body" defaultValue={item.body ?? ""} rows={14}
              className="w-full rounded-md bg-slate-900 border border-slate-700 px-3 py-2 font-mono text-sm" />
            <button className="rounded-md border border-slate-600 px-4 py-2 text-sm">Save as new version</button>
            <p className="text-xs text-slate-500">Saving re-runs the checks. If this was approved, it comes back for approval.</p>
          </form>
        </section>

        <section>
          <h2 className="font-semibold mb-3">Sources used</h2>
          {citations.length === 0 ? <p className="text-sm text-slate-500">No citations.</p> : (
            <ul className="space-y-2 text-sm">
              {citations.map((c, n) => (
                <li key={n}><span className="text-[#C9A96E]">{c.figure ?? "claim"}</span> {c.claim}
                  <span className="text-slate-500"> · {c.url ? <a className="underline" href={c.url}>{c.source}</a> : c.source} (tier {c.tier}{c.period_covered ? `, ${c.period_covered}` : ""})</span></li>
              ))}
            </ul>
          )}
        </section>

        <section>
          <h2 className="font-semibold mb-3">Brief</h2>
          <dl className="grid grid-cols-[160px_1fr] gap-y-2 text-sm">
            {([["Audience", item.target_audience], ["Their problem", item.audience_problem], ["Key message", item.key_message],
              ["Objective", item.business_objective], ["Funnel stage", item.funnel_stage], ["Visual", item.visual_concept],
              ["Call to action", item.cta], ["Link", item.destination_url]] as const).map(([k, v]) => v ? (
              <div key={k} className="contents"><dt className="text-slate-400">{k}</dt><dd className="break-words">{v}</dd></div>) : null)}
          </dl>
        </section>
      </div>

      <aside className="space-y-8">
        <section className="rounded-lg border border-slate-800 p-5 space-y-4">
          <h2 className="font-semibold">Decision</h2>
          {checks.length > 0 && (
            <ul className="space-y-1 text-xs">
              {checks.map((c, n) => (
                <li key={n} className={c.severity === "blocking" ? "text-rose-300" : "text-amber-300"}>
                  {c.severity === "blocking" ? "Blocking" : "Warning"}: {c.detail}</li>
              ))}
            </ul>
          )}
          {item.status === "awaiting_approval" && (
            <form action={approveItem}>
              <input type="hidden" name="id" value={item.id} />
              <button disabled={blocked} className="w-full rounded-md bg-emerald-600 disabled:bg-slate-700 disabled:text-slate-400 font-semibold py-2 text-sm">
                {blocked ? "Fix blocking checks to approve" : "Approve this version"}</button>
            </form>
          )}
          {["awaiting_approval", "approved", "scheduled"].includes(item.status) && (
            <form className="space-y-2">
              <input type="hidden" name="id" value={item.id} />
              <textarea name="feedback" rows={3} placeholder="Feedback, a different angle, or what to change"
                className="w-full rounded-md bg-slate-900 border border-slate-700 px-3 py-2 text-sm" />
              <div className="flex gap-2">
                <button formAction={requestRevision} className="flex-1 rounded-md border border-amber-600 text-amber-300 py-2 text-sm">Request revision</button>
                <button formAction={rejectItem} className="flex-1 rounded-md border border-rose-700 text-rose-300 py-2 text-sm">Reject</button>
              </div>
            </form>
          )}
          <form action={rescheduleItem} className="space-y-2">
            <input type="hidden" name="id" value={item.id} />
            <label className="text-xs text-slate-400 block">Publication time (Dubai)</label>
            <input type="datetime-local" name="when" defaultValue={dubaiLocal} required
              className="w-full rounded-md bg-slate-900 border border-slate-700 px-3 py-2 text-sm" />
            <button className="w-full rounded-md border border-slate-600 py-2 text-sm">Change date</button>
          </form>
          {item.status === "approved" && (
            <form action={scheduleItem}>
              <input type="hidden" name="id" value={item.id} />
              <button className="w-full rounded-md bg-sky-700 font-semibold py-2 text-sm">Schedule</button>
            </form>
          )}
        </section>

        <section>
          <h2 className="font-semibold mb-2 text-sm">Versions</h2>
          <ul className="text-xs text-slate-400 space-y-1">
            {versions.map((v) => <li key={v.id}>v{v.version} · {v.author} · {dubaiTime(v.created_at)}</li>)}
          </ul>
        </section>
        {approvals.length > 0 && (
          <section>
            <h2 className="font-semibold mb-2 text-sm">Decisions</h2>
            <ul className="text-xs text-slate-400 space-y-1">
              {approvals.map((a, n) => <li key={n}>{a.decision.replace(/_/g, " ")} · {dubaiTime(a.decided_at)}{a.feedback ? `: ${a.feedback}` : ""}</li>)}
            </ul>
          </section>
        )}
      </aside>
    </div>
  );
}

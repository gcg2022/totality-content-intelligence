import { Suspense } from "react";
import { connection } from "next/server";
import { recentLeads } from "@/lib/workflows/leads";
import { addLeadAction } from "../actions";
import { BRAND_SHORT, Loading, Nav } from "@/components/ui";

const input = "rounded-md bg-slate-900 border border-slate-700 px-3 py-2 text-sm w-full";

export default function Leads() {
  return (
    <>
      <Nav />
      <main className="mx-auto max-w-6xl px-6 py-10 space-y-12">
        <section>
          <h1 className="text-2xl font-semibold">Leads</h1>
          <p className="text-sm text-slate-400 mt-1 mb-6">
            Log enquiries here. If the link they came through had a content code in utm_content (for example BER-2027-01-004),
            the lead is credited to that post. Without a code it is not credited to anything.
          </p>
          <form action={addLeadAction} className="grid md:grid-cols-4 gap-3 text-sm">
            <label className="space-y-1">Account<select name="brand" className={input}><option value="">Unknown</option><option value="ber">Ber Mitchell</option><option value="tre">Totality Real Estate</option><option value="tca">Totality Capital Advisory</option></select></label>
            <label className="space-y-1">Channel<select name="channel" className={input}>{["whatsapp", "calendly", "form", "linkedin_dm", "deal_signup", "other"].map((c) => <option key={c} value={c}>{c.replace("_", " ")}</option>)}</select></label>
            <label className="space-y-1">Content code (utm_content)<input name="utm_content" placeholder="BER-2027-01-004" className={input} /></label>
            <label className="space-y-1">Qualified?<select name="qualified" className={input}><option value="">Not yet known</option><option value="yes">Yes</option><option value="no">No</option></select></label>
            <label className="space-y-1">utm_source<input name="utm_source" className={input} /></label>
            <label className="space-y-1">utm_campaign<input name="utm_campaign" className={input} /></label>
            <label className="space-y-1">Pipeline value (AED)<input name="value" inputMode="numeric" className={input} /></label>
            <label className="space-y-1">Notes (no personal details)<input name="notes" className={input} /></label>
            <div><button className="rounded-md border border-slate-600 px-4 py-2">Add lead</button></div>
          </form>
        </section>
        <Suspense fallback={<Loading />}><LeadList /></Suspense>
      </main>
    </>
  );
}

async function LeadList() {
  await connection();
  const leads = await recentLeads();
  if (!leads.length) return <p className="text-sm text-slate-500">No leads logged yet.</p>;
  return (
    <table className="w-full text-sm">
      <thead className="text-left text-slate-400"><tr><th className="py-2">When</th><th>Account</th><th>Channel</th><th>Credited to</th><th>Qualified</th><th>Value (AED)</th><th>Notes</th></tr></thead>
      <tbody>
        {leads.map((l) => (
          <tr key={l.id} className="border-t border-slate-800">
            <td className="py-2">{new Date(l.created_at).toLocaleDateString("en-GB", { timeZone: "Asia/Dubai" })}</td>
            <td>{l.brand ? BRAND_SHORT[l.brand] : "?"}</td><td>{l.channel}</td>
            <td>{l.attributed ?? (l.utm_content ? `${l.utm_content} (no match)` : "none")}</td>
            <td>{l.qualified === null ? "?" : l.qualified ? "yes" : "no"}</td>
            <td>{l.pipeline_value_aed ? Number(l.pipeline_value_aed).toLocaleString("en-GB") : ""}</td><td>{l.notes}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

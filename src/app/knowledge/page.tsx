import { Suspense } from "react";
import { connection } from "next/server";
import { listOpinions } from "@/lib/db/knowledge";
import { addSample, answerOpinion } from "../actions";
import { Loading, Nav } from "@/components/ui";

export default function Knowledge() {
  return (
    <>
      <Nav />
      <main className="mx-auto max-w-4xl px-6 py-10 space-y-12">
        <Suspense fallback={<Loading />}><KnowledgeData /></Suspense>
      </main>
    </>
  );
}

async function KnowledgeData() {
  await connection();
  const opinions = await listOpinions();
  const open = opinions.filter((o) => o.status === "asked");
  const answered = opinions.filter((o) => o.status !== "asked");
  return (
    <>
      <section>
        <h1 className="text-2xl font-semibold">Questions for you</h1>
        <p className="text-sm text-slate-400 mt-1 mb-6">Your answers become approved opinions. Your posts are only ever written from these, your writing samples and verified facts.</p>
        {open.length === 0 ? <p className="text-sm text-slate-500">No open questions.</p> : (
          <ul className="space-y-6">
            {open.map((o) => (
              <li key={o.id}>
                <form action={answerOpinion} className="space-y-2">
                  <input type="hidden" name="id" value={o.id} />
                  <p className="font-medium">{o.question}</p>
                  <textarea name="answer" rows={3} required className="w-full rounded-md bg-slate-900 border border-slate-700 px-3 py-2 text-sm" />
                  <button className="rounded-md border border-slate-600 px-4 py-1.5 text-sm">Save answer</button>
                </form>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2 className="text-lg font-semibold mb-4">Approved opinions ({answered.length})</h2>
        <ul className="space-y-4 text-sm">
          {answered.map((o) => (
            <li key={o.id}><p className="text-slate-400">{o.question}</p><p className="mt-1">{o.answer}</p></li>
          ))}
        </ul>
      </section>

      <section>
        <h2 className="text-lg font-semibold mb-2">Add a writing sample</h2>
        <p className="text-sm text-slate-400 mb-4">Paste a post you wrote and like. The writer copies its rhythm, not its topic.</p>
        <form action={addSample} className="space-y-2">
          <select name="brand" className="rounded-md bg-slate-900 border border-slate-700 px-3 py-2 text-sm">
            <option value="ber">Ber Mitchell</option><option value="tre">Totality Real Estate</option><option value="tca">Totality Capital Advisory</option>
          </select>
          <textarea name="body" rows={6} required className="w-full rounded-md bg-slate-900 border border-slate-700 px-3 py-2 text-sm" />
          <input name="url" placeholder="Link to the original (optional)" className="w-full rounded-md bg-slate-900 border border-slate-700 px-3 py-2 text-sm" />
          <button className="rounded-md border border-slate-600 px-4 py-1.5 text-sm">Add sample</button>
        </form>
      </section>
    </>
  );
}

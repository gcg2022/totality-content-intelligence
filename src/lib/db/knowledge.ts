import { audit, q, workspaceId } from "./index";

export interface OpinionRow { id: string; question: string; answer: string | null; topics: string[]; status: string; created_at: string }

export async function listOpinions(): Promise<OpinionRow[]> {
  const ws = await workspaceId();
  return q<OpinionRow>(
    `select id, question, answer, topics, status, created_at from opinions where workspace_id = $1
     order by case status when 'asked' then 0 when 'answered' then 1 else 2 end, created_at desc`,
    [ws],
  );
}

export async function askOpinion(question: string, topics: string[], actor: string) {
  const ws = await workspaceId();
  const rows = await q<{ id: string }>(
    "insert into opinions (workspace_id, question, topics) values ($1, $2, $3) returning id",
    [ws, question, topics],
  );
  await audit(actor, "opinion.ask", "opinion", rows[0].id);
  return rows[0].id;
}

/** Ber's own answer. Answering counts as approval: these are his words. */
export async function answerOpinion(id: string, answer: string, actor: string) {
  await q("update opinions set answer = $2, status = 'approved', approved_at = now() where id = $1", [id, answer]);
  await audit(actor, "opinion.answer", "opinion", id);
}

export async function approvedOpinions(topics?: string[]): Promise<OpinionRow[]> {
  const ws = await workspaceId();
  if (topics?.length) {
    return q<OpinionRow>(
      "select id, question, answer, topics, status, created_at from opinions where workspace_id = $1 and status = 'approved' and topics && $2 order by approved_at desc limit 20",
      [ws, topics],
    );
  }
  return q<OpinionRow>(
    "select id, question, answer, topics, status, created_at from opinions where workspace_id = $1 and status = 'approved' order by approved_at desc limit 20",
    [ws],
  );
}

export async function writingSamples(brand: string, limit = 12) {
  return q<{ body: string }>(
    `select s.body from writing_samples s join brands b on b.id = s.brand_id
     where b.slug = $1 and s.approved_as_style order by s.published_at desc nulls last limit $2`,
    [brand, limit],
  );
}

export async function addWritingSample(brand: string, body: string, sourceUrl: string | null, actor: string) {
  const rows = await q<{ id: string }>(
    `insert into writing_samples (workspace_id, brand_id, body, source_url, approved_as_style)
     select b.workspace_id, b.id, $2, $3, true from brands b join workspaces w on w.id = b.workspace_id
     where w.slug = coalesce(current_setting('tci.workspace', true), 'totality') and b.slug = $1 returning id`,
    [brand, body, sourceUrl],
  );
  await audit(actor, "sample.add", "writing_sample", rows[0]?.id ?? null);
}

export async function verifiedFacts(brand: string) {
  return q<{ statement: string; source: string | null; verified_at: string | null }>(
    `select f.statement, s.name as source, f.verified_at from knowledge_facts f
     left join sources s on s.id = f.source_id left join brands b on b.id = f.brand_id
     where f.status = 'verified' and (b.slug = $1 or f.brand_id is null)`,
    [brand],
  );
}

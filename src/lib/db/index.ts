import { Pool, type PoolClient, type QueryResultRow } from "pg";

/**
 * Server-only Postgres access. Works with Supabase (DATABASE_URL = the pooled
 * connection string) and with a local Postgres for development.
 */

declare global {
  var __tciPool: Pool | undefined;
}

export function pool(): Pool {
  if (!globalThis.__tciPool) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error("DATABASE_URL is not set");
    globalThis.__tciPool = new Pool({ connectionString, max: 5 });
  }
  return globalThis.__tciPool;
}

export async function q<T extends QueryResultRow = QueryResultRow>(text: string, params: unknown[] = []): Promise<T[]> {
  const res = await pool().query<T>(text, params);
  return res.rows;
}

export async function one<T extends QueryResultRow = QueryResultRow>(text: string, params: unknown[] = []): Promise<T> {
  const rows = await q<T>(text, params);
  if (rows.length !== 1) throw new Error(`Expected one row, got ${rows.length}`);
  return rows[0];
}

export async function tx<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool().connect();
  try {
    await client.query("begin");
    const out = await fn(client);
    await client.query("commit");
    return out;
  } catch (e) {
    await client.query("rollback");
    throw e;
  } finally {
    client.release();
  }
}

export const WORKSPACE_SLUG = process.env.WORKSPACE_SLUG ?? "totality";

export async function workspaceId(): Promise<string> {
  const row = await one<{ id: string }>("select id from workspaces where slug = $1", [WORKSPACE_SLUG]);
  return row.id;
}

export async function audit(actor: string, action: string, entity: string | null, entityId: string | null, detail: object = {}) {
  await q(
    "insert into audit_log (workspace_id, actor, action, entity, entity_id, detail) select id, $2, $3, $4, $5, $6 from workspaces where slug = $1",
    [WORKSPACE_SLUG, actor, action, entity, entityId, JSON.stringify(detail)],
  );
}

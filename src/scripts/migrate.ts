/**
 * Applies supabase/migrations/*.sql in order, once each, then the seed.
 * Run against Supabase: DATABASE_URL=... npm run db:migrate
 */
import { readdirSync, readFileSync } from "node:fs";
import { Client } from "pg";

async function main() {
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  await db.query("create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())");
  await db.query("alter table schema_migrations enable row level security");
  const done = new Set((await db.query<{ name: string }>("select name from schema_migrations")).rows.map((r) => r.name));
  for (const f of readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort()) {
    if (done.has(f)) continue;
    await db.query("begin");
    try {
      await db.query(readFileSync(`supabase/migrations/${f}`, "utf8"));
      await db.query("insert into schema_migrations (name) values ($1)", [f]);
      await db.query("commit");
      console.log(`applied ${f}`);
    } catch (e) {
      await db.query("rollback");
      throw e;
    }
  }
  await db.query(readFileSync("supabase/seed.sql", "utf8"));
  console.log("seed applied");
  await db.end();
}

main().catch((e) => { console.error(e); process.exit(1); });

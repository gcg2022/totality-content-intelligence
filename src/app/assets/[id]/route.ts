import { readFile } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { one } from "@/lib/db";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", pdf: "application/pdf" };

/** Serves a stored asset to the signed-in dashboard (the proxy guards this route). */
export async function GET(_req: Request, ctx: RouteContext<"/assets/[id]">) {
  const { id } = await ctx.params;
  if (!UUID.test(id)) return new Response("Not found", { status: 404 });
  const row = await one<{ storage_path: string }>("select storage_path from assets where id = $1", [id]).catch(() => null);
  if (!row) return new Response("Not found", { status: 404 });
  const root = resolve(process.env.STORAGE_DIR ?? "storage");
  const path = resolve(row.storage_path);
  if (!path.startsWith(root + sep)) return new Response("Not found", { status: 404 });
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  const bytes = await readFile(path).catch(() => null);
  if (!bytes) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(bytes), { headers: { "content-type": TYPES[ext] ?? "application/octet-stream", "cache-control": "private, max-age=3600" } });
}

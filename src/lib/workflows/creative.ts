import { z } from "zod";
import { audit, one, q, workspaceId } from "../db";
import { advance, getAssets, getCitationInputs, getItem, saveVersion } from "../db/content";
import { dataCardSvg, uncitedValues } from "../creative/cards";
import { renderPng, storeAsset } from "../creative/render";

/**
 * Creative step. Data cards are drawn by code. Photos and illustrations are not
 * generated yet (no image service is switched on): those posts wait for Ber to
 * upload an image in the studio.
 */

const Brief = z.object({
  kind: z.enum(["none", "data_card", "chart", "photo", "illustration"]),
  description: z.string(),
  data: z.array(z.object({ label: z.string(), value: z.string() })),
});

export function parseBrief(raw: string | null): z.infer<typeof Brief> | null {
  if (!raw) return null;
  try { return Brief.parse(JSON.parse(raw)); } catch { return null; }
}

async function addAsset(brand: string, kind: string, path: string, alt: string, generator: string, aiGenerated: boolean) {
  const ws = await workspaceId();
  return one<{ id: string }>(
    `insert into assets (workspace_id, brand_id, kind, storage_path, width, height, alt_text, generator, ai_generated)
     select $1, b.id, $2, $3, 1200, 1200, $4, $5, $6 from brands b where b.workspace_id = $1 and b.slug = $7 returning id`,
    [ws, kind, path, alt, generator, aiGenerated, brand],
  );
}

async function note(itemId: string, detail: string) {
  await q(
    `insert into editorial_checks (content_version_id, check_name, severity, passed, detail)
     select current_version_id, 'creative', 'info', true, $2 from content_items where id = $1`,
    [itemId, detail],
  );
}

/**
 * For an item in creative_production: draw a data card when the writer's brief
 * has data that the post cites, attach it as a new version, and send the item
 * for approval. A text post with a valid data card becomes an image post.
 */
export async function produceVisual(itemId: string): Promise<{ status: string; detail: string }> {
  const item = await getItem(itemId);
  if (item.status !== "creative_production") return { status: item.status, detail: "not in creative production" };
  if ((await getAssets(itemId)).length) {
    await advance(itemId, "awaiting_approval", "agent:creative");
    return { status: "awaiting_approval", detail: "visual already attached" };
  }
  const brief = parseBrief(item.visual_concept);
  const citations = await getCitationInputs(itemId);
  if (brief && (brief.kind === "data_card" || brief.kind === "chart") && brief.data.length) {
    const missing = uncitedValues(brief.data, citations.map((c) => c.figure).filter((f): f is string => !!f));
    if (missing.length) {
      const detail = `Data card not drawn: ${missing.join(", ")} not cited in the post.`;
      await note(itemId, detail);
      return item.format === "text" ? await textOnly(itemId, detail) : { status: item.status, detail };
    }
    const sources = [...new Set(citations.filter((c) => brief.data.some((d) => d.value === c.figure)).map((c) => c.sourceKey))];
    const svg = dataCardSvg({ title: item.hook ?? item.working_title, items: brief.data, source: sources.join(", "), brand: item.brand });
    const path = storeAsset(`${item.content_code}-v${(item.version ?? 0) + 1}-card.png`, renderPng(svg));
    const asset = await addAsset(item.brand, "chart", path, `${brief.description} (${brief.data.map((d) => `${d.label} ${d.value}`).join("; ")})`, "template:data-card", false);
    if (item.format === "text") await q("update content_items set format = 'image' where id = $1", [itemId]);
    const saved = await saveVersion(itemId, { body: item.body ?? "", headline: item.headline, citations, assetIds: [asset.id] }, "agent:creative");
    if (saved.findings.some((f) => f.severity === "blocking" && f.check !== "open_placeholder")) {
      return { status: "creative_production", detail: "card attached but the version has blocking checks" };
    }
    await advance(itemId, "awaiting_approval", "agent:creative");
    await audit("agent:creative", "creative.card", "content_item", itemId, { asset: asset.id });
    return { status: "awaiting_approval", detail: "data card attached" };
  }
  if (item.format === "text") return textOnly(itemId, "No visual needed.");
  const detail = brief?.kind === "photo" || brief?.kind === "illustration"
    ? `Needs a ${brief.kind}: ${brief.description}. Upload it in the studio.`
    : "Needs a visual. Upload it in the studio.";
  await note(itemId, detail);
  return { status: "creative_production", detail };
}

async function textOnly(itemId: string, detail: string) {
  await advance(itemId, "awaiting_approval", "agent:creative");
  return { status: "awaiting_approval", detail };
}

/** Ber's own image, uploaded in the studio. Replaces the current image unless the post is multi-image. */
export async function attachUpload(itemId: string, fileName: string, bytes: Buffer, alt: string, actor: string) {
  const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
  if (!["png", "jpg", "jpeg", "webp"].includes(ext)) throw new Error("Upload a PNG, JPG or WebP image");
  const sig = bytes.subarray(0, 12);
  const isImage = sig.subarray(1, 4).toString() === "PNG" || (sig[0] === 0xff && sig[1] === 0xd8) || sig.subarray(8, 12).toString() === "WEBP";
  if (!isImage) throw new Error("That file is not an image");
  const item = await getItem(itemId);
  const path = storeAsset(`${item.content_code}-${Date.now()}.${ext}`, bytes);
  const asset = await addAsset(item.brand, "photo", path, alt, "upload", false);
  const existing = item.format === "multi_image" ? (await getAssets(itemId)).map((a) => a.id) : [];
  if (item.format === "text") await q("update content_items set format = 'image' where id = $1", [itemId]);
  await saveVersion(itemId, { body: item.body ?? "", headline: item.headline, citations: await getCitationInputs(itemId), assetIds: [...existing, asset.id] }, actor);
  const after = await getItem(itemId);
  if (after.status === "creative_production") await advance(itemId, "awaiting_approval", actor);
  return asset.id;
}

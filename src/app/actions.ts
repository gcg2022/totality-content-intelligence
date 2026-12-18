"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { passwordMatches, SESSION_COOKIE, signSession, verifySession } from "@/lib/auth";
import * as content from "@/lib/db/content";
import * as knowledge from "@/lib/db/knowledge";

async function actor(): Promise<string> {
  const user = await verifySession((await cookies()).get(SESSION_COOKIE)?.value);
  if (!user) redirect("/login");
  return `user:${user}`;
}

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

export async function login(form: FormData) {
  if (!passwordMatches(str(form, "password"))) redirect("/login?error=1");
  (await cookies()).set(SESSION_COOKIE, await signSession("ber"), {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 7 * 24 * 3600,
  });
  redirect("/");
}

export async function logout() {
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/login");
}

export async function saveEdit(form: FormData) {
  const who = await actor();
  const id = str(form, "id");
  const item = await content.getItem(id);
  const [keyed, assets] = await Promise.all([content.getCitationInputs(id), content.getAssets(id)]);
  await content.saveVersion(id, {
    body: str(form, "body"),
    headline: str(form, "headline") || item.headline,
    assetIds: assets.map((a) => a.id), // the image stays with the text
    citations: keyed, // Ber's edits keep the draft's citations; lint flags any new uncited figure
  }, who);
  revalidatePath(`/content/${id}`);
}

export async function approveItem(form: FormData) {
  const who = await actor();
  const id = str(form, "id");
  await content.approve(id, who, str(form, "feedback") || undefined);
  revalidatePath(`/content/${id}`);
}

export async function approveMany(form: FormData) {
  const who = await actor();
  const ids = form.getAll("ids").map(String);
  for (const id of ids) {
    try { await content.approve(id, who); } catch { /* items with blocking checks stay in the queue */ }
  }
  revalidatePath("/queue");
}

export async function requestRevision(form: FormData) {
  const who = await actor();
  const id = str(form, "id");
  await content.decide(id, "revision_requested", who, str(form, "feedback") || "Revision requested");
  revalidatePath(`/content/${id}`);
}

export async function rejectItem(form: FormData) {
  const who = await actor();
  const id = str(form, "id");
  await content.decide(id, "rejected", who, str(form, "feedback") || "Rejected");
  revalidatePath(`/content/${id}`);
}

export async function rescheduleItem(form: FormData) {
  const who = await actor();
  const id = str(form, "id");
  const local = str(form, "when"); // datetime-local in Dubai time
  await content.reschedule(id, `${local}:00+04:00`, who);
  revalidatePath(`/content/${id}`);
}

export async function scheduleItem(form: FormData) {
  const who = await actor();
  const id = str(form, "id");
  await content.schedule(id, who);
  revalidatePath(`/content/${id}`);
}

export async function togglePause(form: FormData) {
  const who = await actor();
  await content.setPublishingPaused(str(form, "paused") === "true", who);
  revalidatePath("/");
}

export async function answerOpinion(form: FormData) {
  const who = await actor();
  await knowledge.answerOpinion(str(form, "id"), str(form, "answer"), who);
  revalidatePath("/knowledge");
}

export async function addSample(form: FormData) {
  const who = await actor();
  await knowledge.addWritingSample(str(form, "brand"), str(form, "body"), str(form, "url") || null, who);
  revalidatePath("/knowledge");
}

const BRANDS = ["ber", "tre", "tca"] as const;
const brandOf = (f: FormData) => {
  const b = str(f, "brand");
  if (!(BRANDS as readonly string[]).includes(b)) throw new Error("Pick a brand");
  return b as (typeof BRANDS)[number];
};
async function fileOf(f: FormData, key: string) {
  const file = f.get(key);
  if (!(file instanceof File) || file.size === 0) throw new Error("Choose a file");
  if (file.size > 10 * 1024 * 1024) throw new Error("File is over 10 MB");
  return { name: file.name, bytes: Buffer.from(await file.arrayBuffer()) };
}

export async function uploadImage(form: FormData) {
  const who = await actor();
  const id = str(form, "id");
  const { name, bytes } = await fileOf(form, "image");
  const { attachUpload } = await import("@/lib/workflows/creative");
  await attachUpload(id, name, bytes, str(form, "alt") || "Image", who);
  revalidatePath(`/content/${id}`);
}

export async function importAnalytics(form: FormData) {
  const who = await actor();
  const { name, bytes } = await fileOf(form, "file");
  const { importExport } = await import("@/lib/workflows/analytics");
  await importExport(brandOf(form), name, bytes, who);
  revalidatePath("/analytics");
}

export async function addLeadAction(form: FormData) {
  const who = await actor();
  const { addLead } = await import("@/lib/workflows/leads");
  const channel = str(form, "channel") as Parameters<typeof addLead>[0]["channel"];
  const value = str(form, "value");
  await addLead({
    brand: str(form, "brand") ? brandOf(form) : null, channel,
    utmSource: str(form, "utm_source") || null, utmCampaign: str(form, "utm_campaign") || null, utmContent: str(form, "utm_content") || null,
    qualified: str(form, "qualified") === "yes" ? true : str(form, "qualified") === "no" ? false : null,
    pipelineValueAed: value ? Number(value.replace(/[, ]/g, "")) : null, notes: str(form, "notes") || null,
  }, who);
  revalidatePath("/leads");
}

export async function runReport(form: FormData) {
  await actor();
  const { buildReport } = await import("@/lib/workflows/reports");
  await buildReport(str(form, "kind") === "monthly" ? "monthly" : "weekly");
  revalidatePath("/reports");
}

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

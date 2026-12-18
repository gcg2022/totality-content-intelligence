import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Resvg } from "@resvg/resvg-js";

export function renderPng(svg: string): Buffer {
  return new Resvg(svg, { fitTo: { mode: "width", value: 1200 }, font: { loadSystemFonts: true, defaultFontFamily: "Inter" } }).render().asPng();
}

/** Local storage for now; object storage when hosting is set up. */
export function storeAsset(name: string, bytes: Buffer, root = process.env.STORAGE_DIR ?? "storage"): string {
  const dir = join(root, "assets");
  mkdirSync(dir, { recursive: true });
  const safe = name.replace(/[^A-Za-z0-9._-]/g, "_");
  const path = join(dir, safe);
  writeFileSync(path, bytes);
  return path;
}

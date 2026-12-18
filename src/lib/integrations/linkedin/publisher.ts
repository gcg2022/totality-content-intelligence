/**
 * LinkedIn publishing.
 *
 * STATUS: SIMULATED. The Community Management API application is in review
 * (applied 2026-12-18). Until approved, only SimulatedPublisher exists. It
 * writes nothing to LinkedIn and every result is marked method "simulated".
 *
 * Native articles and newsletters cannot be published through any LinkedIn API.
 * They always go through the manual package flow.
 */

export type LinkedInFormat = "text" | "image" | "multi_image" | "document" | "video" | "link" | "article" | "newsletter";

export interface PublishRequest {
  idempotencyKey: string;      // content_code + version hash
  accountUrn: string;          // urn:li:person:... or urn:li:organization:...
  format: LinkedInFormat;
  commentary: string;          // max 3,000 characters
  assetPaths?: string[];
  link?: { url: string; title: string; description?: string; thumbnailPath?: string };
}

export interface PublishResult {
  method: "api" | "manual" | "simulated";
  externalPostId: string | null;
  externalUrl: string | null;
  publishedAt: string | null;
}

export interface Publisher {
  publish(req: PublishRequest): Promise<PublishResult>;
}

export const API_UNSUPPORTED: LinkedInFormat[] = ["article", "newsletter"];

export function validate(req: PublishRequest): string[] {
  const errs: string[] = [];
  if (req.commentary.length > 3000) errs.push(`commentary is ${req.commentary.length} characters; max 3,000`);
  if (API_UNSUPPORTED.includes(req.format)) errs.push(`${req.format} cannot be published by API; use the manual package`);
  if (req.format === "multi_image" && ((req.assetPaths?.length ?? 0) < 2 || (req.assetPaths?.length ?? 0) > 20)) {
    errs.push("multi_image needs 2 to 20 images");
  }
  if (["image", "document", "video"].includes(req.format) && !req.assetPaths?.length) {
    errs.push(`${req.format} post needs an asset`);
  }
  return errs;
}

export class SimulatedPublisher implements Publisher {
  readonly published = new Map<string, PublishResult>();

  async publish(req: PublishRequest): Promise<PublishResult> {
    const errs = validate(req);
    if (errs.length) throw new Error(errs.join("; "));
    const existing = this.published.get(req.idempotencyKey);
    if (existing) return existing; // duplicate prevention
    const result: PublishResult = {
      method: "simulated",
      externalPostId: `simulated:${req.idempotencyKey}`,
      externalUrl: null,
      publishedAt: new Date().toISOString(),
    };
    this.published.set(req.idempotencyKey, result);
    return result;
  }
}

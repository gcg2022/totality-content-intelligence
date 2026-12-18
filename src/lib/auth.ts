/**
 * Single-owner dashboard login. The session cookie is an HMAC of the user name
 * and expiry, signed with SESSION_SECRET. Uses Web Crypto so it runs in proxy.ts.
 * Replace with Supabase Auth when more users are added.
 */
export const SESSION_COOKIE = "tci_session";
const enc = new TextEncoder();

async function key(): Promise<CryptoKey> {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) throw new Error("SESSION_SECRET must be set (32+ characters)");
  return crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

const b64 = (buf: ArrayBuffer) => Buffer.from(buf).toString("base64url");

export async function signSession(user: string, ttlHours = 24 * 7): Promise<string> {
  const payload = `${user}.${Date.now() + ttlHours * 3600_000}`;
  const sig = await crypto.subtle.sign("HMAC", await key(), enc.encode(payload));
  return `${payload}.${b64(sig)}`;
}

export async function verifySession(token: string | undefined): Promise<string | null> {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [user, exp, sig] = parts;
  if (Number(exp) < Date.now()) return null;
  const ok = await crypto.subtle.verify("HMAC", await key(), Buffer.from(sig, "base64url"), enc.encode(`${user}.${exp}`));
  return ok ? user : null;
}

export function passwordMatches(input: string): boolean {
  const expected = process.env.DASHBOARD_PASSWORD;
  if (!expected) return false;
  const a = enc.encode(input);
  const b = enc.encode(expected);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

/**
 * Deterministic editorial checks. These run before the AI editor and before
 * anything reaches the approval queue. Blocking findings stop the draft.
 * Rules come from config/writing-rules.md.
 */

export type Severity = "info" | "warning" | "blocking";

export interface Finding {
  check: string;
  severity: Severity;
  detail: string;
}

export interface LintInput {
  body: string;
  brand: "ber" | "tre" | "tca";
  /** figures (numbers as written) that have a citation attached */
  citedFigures?: string[];
  /** set when the post promotes one specific unit or project in Dubai */
  promotesSpecificProperty?: boolean;
  trakheesiPermit?: string | null;
}

const EM_DASH = /\u2014/;

const PUFFERY = [
  "rich heritage", "stands as a testament", "testament to", "boasts", "renowned", "vibrant",
  "plays a vital role", "game-changer", "game changer", "unlock", "navigate the landscape",
  "in today's fast-paced world", "ever-evolving", "seamless", "cutting-edge", "world-class",
];
const FILLER = [
  "moreover", "furthermore", "additionally", "in conclusion", "it's important to note",
  "it is important to note", "it's worth mentioning", "it is worth mentioning",
];
const VAGUE_AUTHORITY = ["studies show", "experts agree", "it is widely regarded", "research shows"];
const GUARANTEE = [
  /guarantee[ds]?\s+(return|yield|profit|income)/i,
  /risk[- ]free/i,
  /can'?t lose/i,
  /assured\s+(return|yield)s?/i,
];
const OFFER_LANGUAGE = [/investment mandate/i, /private investment opportunit/i, /\binvest with us\b/i];
const SELF_INTRO = /^\s*ber mitchell,\s*ceo of totality/i;

// Numbers worth citing: percentages, currency amounts, figures with units or thousands separators.
const FIGURE = /(?:AED|USD|\$|€|£)\s?\d[\d,.]*\s?(?:[kKmMbB]n?)?|\d[\d,.]*\s?%|\b\d{1,3}(?:,\d{3})+\b|\b\d+(?:\.\d+)?\s?(?:sqft|sq ft|bn|billion|million)\b/g;

const EMOJI = /\p{Extended_Pictographic}/gu;

function countMatches(haystack: string, needles: string[]): string[] {
  const lower = haystack.toLowerCase();
  return needles.filter((n) => lower.includes(n));
}

export function extractFigures(body: string): string[] {
  return [...new Set(body.match(FIGURE) ?? [])].map((f) => f.trim());
}

export function lint(input: LintInput): Finding[] {
  const { body, brand } = input;
  const out: Finding[] = [];

  if (EM_DASH.test(body)) {
    out.push({ check: "em_dash", severity: "blocking", detail: "Contains an em dash. Use a comma, full stop or rewrite." });
  }

  const hashtags = body.match(/(^|\s)#[\p{L}\d_]+/gu) ?? [];
  if (hashtags.length > 3) {
    out.push({ check: "hashtags", severity: "blocking", detail: `${hashtags.length} hashtags; the limit is 3.` });
  }

  const emoji = body.match(EMOJI) ?? [];
  if (emoji.length > 1) {
    out.push({ check: "emoji", severity: "blocking", detail: `${emoji.length} emoji; the limit is 1.` });
  }

  if (SELF_INTRO.test(body)) {
    out.push({ check: "self_intro", severity: "blocking", detail: 'Opens with the "Ber Mitchell, CEO of Totality" template.' });
  }

  for (const re of GUARANTEE) {
    if (re.test(body)) {
      out.push({ check: "guaranteed_returns", severity: "blocking", detail: `Implies guaranteed returns: ${re}` });
    }
  }

  if (brand === "tca") {
    for (const re of OFFER_LANGUAGE) {
      if (re.test(body)) {
        out.push({ check: "tca_offer_language", severity: "blocking", detail: `Reads as an offer or solicitation: ${re}. Needs compliance-approved wording.` });
      }
    }
  }

  if (input.promotesSpecificProperty && !input.trakheesiPermit) {
    out.push({ check: "trakheesi_permit", severity: "blocking", detail: "Promotes a specific property without a DLD Trakheesi permit number." });
  }

  const cited = new Set((input.citedFigures ?? []).map((f) => f.replace(/\s/g, "")));
  const uncited = extractFigures(body).filter((f) => !cited.has(f.replace(/\s/g, "")));
  if (uncited.length > 0) {
    out.push({ check: "uncited_figures", severity: "blocking", detail: `Figures without a citation: ${uncited.join(", ")}` });
  }

  const puffery = countMatches(body, PUFFERY);
  const filler = countMatches(body, FILLER);
  const vague = countMatches(body, VAGUE_AUTHORITY);
  const tells = [...puffery, ...filler, ...vague];
  if (tells.length >= 3) {
    out.push({ check: "ai_tells", severity: "blocking", detail: `Cluster of AI tells: ${tells.join(", ")}. Rewrite.` });
  } else if (tells.length > 0) {
    out.push({ check: "ai_tells", severity: "warning", detail: `AI tells: ${tells.join(", ")}` });
  }

  if (/not only\b[^.]{0,80}\bbut also\b/i.test(body) || /it'?s not just\b[^.]{0,60}\bit'?s\b/i.test(body)) {
    out.push({ check: "negative_parallelism", severity: "warning", detail: 'Uses "not only X but also Y" or "not just X, it\'s Y".' });
  }

  if (/\[Ber:[^\]]*\]/.test(body)) {
    out.push({ check: "open_placeholder", severity: "blocking", detail: "Contains a [Ber: ...] placeholder still waiting for Ber's input." });
  }

  return out;
}

export function isBlocked(findings: Finding[]): boolean {
  return findings.some((f) => f.severity === "blocking");
}

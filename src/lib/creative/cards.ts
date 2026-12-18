/**
 * Data cards drawn by code. The writer proposes the data; a card is only drawn
 * when every value on it is a figure the post itself cites, so the image can
 * never say something the text's sources do not.
 */

export interface CardItem { label: string; value: string }
export interface CardSpec { title: string; items: CardItem[]; source: string; brand: "ber" | "tre" | "tca" }

const THEME = {
  ber: { bg: "#0F1724", accent: "#4F7BE8", name: "Ber Mitchell" },
  tre: { bg: "#0E1A24", accent: "#3E9886", name: "Totality Real Estate" },
  tca: { bg: "#14120E", accent: "#B08D57", name: "Totality Capital Advisory" },
} as const;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The numeric part of a figure like "12%", "AED 1.2m" or "1,450". */
export function numericValue(v: string): number | null {
  const m = v.replace(/,/g, "").match(/-?\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : null;
}

const canon = (s: string) => s.toLowerCase().replace(/[\s,]/g, "");

/** Values on the card that the post does not cite. Empty means the card may be drawn. */
export function uncitedValues(items: CardItem[], citedFigures: string[]): string[] {
  const cited = new Set(citedFigures.map(canon));
  return items.map((i) => i.value).filter((v) => !cited.has(canon(v)));
}

function wrap(text: string, max: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    if ((line + " " + w).trim().length > max) { if (line) lines.push(line); line = w; }
    else line = (line + " " + w).trim();
  }
  if (line) lines.push(line);
  return lines.slice(0, 3);
}

/**
 * 1200x1200. Bars when every value is a number with the same unit and there are
 * 2 to 8 items; otherwise a list of stats.
 */
export function dataCardSvg(spec: CardSpec): string {
  const t = THEME[spec.brand];
  const font = 'font-family="Inter, Arial, sans-serif"';
  const title = wrap(spec.title, 34).map((l, i) => `<text x="80" y="${150 + i * 64}" fill="#FFFFFF" ${font} font-size="54" font-weight="700">${esc(l)}</text>`).join("");
  const nums = spec.items.map((i) => numericValue(i.value));
  const unit = (v: string) => v.replace(/[-\d.,\s]/g, "");
  const bars = spec.items.length >= 2 && spec.items.length <= 8 && nums.every((n) => n !== null && n >= 0)
    && new Set(spec.items.map((i) => unit(i.value))).size === 1;

  let body = "";
  if (bars) {
    const max = Math.max(...(nums as number[]), 1);
    const top = 380, h = 620, gap = 24;
    const rowH = Math.min(110, (h - gap * (spec.items.length - 1)) / spec.items.length);
    body = spec.items.map((it, i) => {
      const y = top + i * (rowH + gap);
      const w = Math.max(6, (680 * (nums[i] as number)) / max);
      return `<text x="80" y="${y + rowH / 2 + 12}" fill="#B8C2CC" ${font} font-size="32">${esc(it.label.slice(0, 22))}</text>
  <rect x="440" y="${y}" width="${w}" height="${rowH}" rx="6" fill="${t.accent}"/>
  <text x="${440 + w + 16}" y="${y + rowH / 2 + 14}" fill="#FFFFFF" ${font} font-size="38" font-weight="700">${esc(it.value)}</text>`;
    }).join("\n  ");
  } else {
    body = spec.items.slice(0, 4).map((it, i) => {
      const y = 430 + i * 160;
      return `<text x="80" y="${y}" fill="#FFFFFF" ${font} font-size="96" font-weight="700">${esc(it.value)}</text>
  <text x="80" y="${y + 50}" fill="#B8C2CC" ${font} font-size="34">${esc(it.label.slice(0, 60))}</text>`;
    }).join("\n  ");
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200" viewBox="0 0 1200 1200">
  <rect width="1200" height="1200" fill="${t.bg}"/>
  <rect x="80" y="70" width="120" height="8" fill="${t.accent}"/>
  ${title}
  ${body}
  <text x="80" y="1100" fill="#6F7D8A" ${font} font-size="26">Source: ${esc(spec.source.slice(0, 80))}</text>
  <text x="80" y="1140" fill="#6F7D8A" ${font} font-size="26">${esc(t.name)}</text>
</svg>`;
}

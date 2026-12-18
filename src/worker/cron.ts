/**
 * Five-field cron matching (minute hour day-of-month month day-of-week),
 * evaluated in Asia/Dubai (UTC+4, no daylight saving). Supports *, n, a,b and *\/n.
 */
const DUBAI_OFFSET_MS = 4 * 3600000;

function fieldMatches(field: string, value: number): boolean {
  return field.split(",").some((part) => {
    if (part === "*") return true;
    const step = part.match(/^\*\/(\d+)$/);
    if (step) return value % Number(step[1]) === 0;
    const range = part.match(/^(\d+)-(\d+)$/);
    if (range) return value >= Number(range[1]) && value <= Number(range[2]);
    if (/^\d+$/.test(part)) return Number(part) === value;
    throw new Error(`Unsupported cron field "${part}"`);
  });
}

export function cronMatches(cron: string, at: Date): boolean {
  const f = cron.trim().split(/\s+/);
  if (f.length !== 5) throw new Error(`Cron needs 5 fields: "${cron}"`);
  const d = new Date(at.getTime() + DUBAI_OFFSET_MS);
  return fieldMatches(f[0], d.getUTCMinutes()) && fieldMatches(f[1], d.getUTCHours()) && fieldMatches(f[2], d.getUTCDate())
    && fieldMatches(f[3], d.getUTCMonth() + 1) && fieldMatches(f[4], d.getUTCDay());
}

/** The start of the minute, used as the once-only key for a run. */
export function minuteSlot(at: Date): Date {
  return new Date(Math.floor(at.getTime() / 60000) * 60000);
}

/** YYYY-MM of next month in Dubai time. */
export function nextDubaiMonth(at: Date): string {
  const d = new Date(at.getTime() + DUBAI_OFFSET_MS);
  const y = d.getUTCMonth() === 11 ? d.getUTCFullYear() + 1 : d.getUTCFullYear();
  const m = (d.getUTCMonth() + 1) % 12 + 1;
  return `${y}-${String(m).padStart(2, "0")}`;
}

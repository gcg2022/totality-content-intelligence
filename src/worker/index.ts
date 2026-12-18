/**
 * Worker. Usage:
 *   npm run worker              run the schedule (checks every 20 seconds)
 *   npm run worker -- print     print the schedule and exit
 *   npm run worker -- run <job> run one job now, e.g. research-scan
 */
import { loadBrands, loadRegistry } from "../lib/config";
import { pool } from "../lib/db";
import { cronMatches, minuteSlot } from "./cron";
import { HANDLERS, runJob } from "./jobs";
import { SCHEDULE, TIMEZONE } from "./schedule";

const [cmd, arg] = process.argv.slice(2);

function printSchedule() {
  const brands = loadBrands();
  const registry = loadRegistry();
  console.log(`Totality Content Intelligence worker (schedule in ${TIMEZONE}, publishing ${process.env.PUBLISHING_MODE ?? "simulated"})`);
  console.log(`Brands: ${brands.map((b) => b.slug).join(", ")}. Sources: ${registry.sources.length} (${registry.status}).`);
  for (const job of SCHEDULE) console.log(`  ${job.cron.padEnd(14)} ${job.name.padEnd(18)} ${job.description}`);
}

async function tick() {
  const now = new Date();
  const slot = minuteSlot(now);
  for (const job of SCHEDULE) {
    if (!cronMatches(job.cron, slot)) continue;
    try {
      const res = await runJob(job.name, slot, now);
      if (res) console.log(new Date().toISOString(), job.name, res.status, JSON.stringify(res.detail).slice(0, 300));
    } catch (e) {
      console.error(new Date().toISOString(), job.name, "failed", String(e));
    }
  }
}

async function main() {
  if (cmd === "print") { printSchedule(); return; }
  if (cmd === "run") {
    if (!arg || !HANDLERS[arg]) throw new Error(`Name a job: ${Object.keys(HANDLERS).join(", ")}`);
    // manual runs get their own slot so they never block the scheduled one
    const res = await runJob(arg, new Date(minuteSlot(new Date()).getTime() + 1), new Date());
    console.log(JSON.stringify(res, null, 2));
    await pool().end();
    return;
  }
  printSchedule();
  let running = false;
  const loop = async () => {
    if (running) return; // a long job (weekly prep) must not overlap the next tick
    running = true;
    try { await tick(); } finally { running = false; }
  };
  await loop();
  setInterval(loop, 20000);
}

main().catch((e) => { console.error(e); process.exit(1); });

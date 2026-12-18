/**
 * Worker entry point. Step 2: prints the schedule and validates config.
 * Step 3 adds the job queue and the workflows themselves.
 */
import { loadBrands, loadRegistry } from "../lib/config";
import { SCHEDULE, TIMEZONE } from "./schedule";

const brands = loadBrands();
const registry = loadRegistry();

console.log(`Totality Content Intelligence worker (schedule in ${TIMEZONE})`);
console.log(`Brands: ${brands.map((b) => b.slug).join(", ")}. Sources: ${registry.sources.length} (${registry.status}).`);
for (const job of SCHEDULE) console.log(`  ${job.cron.padEnd(14)} ${job.name.padEnd(18)} ${job.description}`);
console.log("No jobs are executed yet. Workflows arrive in Step 3.");

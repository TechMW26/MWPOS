// Gives every existing distributor a short code (MWD-0001, ...). New distributors get one automatically.
// Dry run (changes nothing):  npx tsx scripts/assign-distributor-codes.ts
// Apply:                      npx tsx scripts/assign-distributor-codes.ts --apply
import { loadEnvConfig } from "@next/env";
loadEnvConfig(process.cwd());

async function main() {
  const apply = process.argv.includes("--apply");
  const { adminDb } = await import("../src/lib/db/admin");
  const { nextDistributorCode } = await import("../src/lib/services/distributor-code");

  const stores = Object.values(((await adminDb.ref("stores").get()).val() as Record<string, any>) ?? {})
    .filter((store) => store.type === "DISTRIBUTOR");
  const withCode = stores.filter((store) => store.code);
  const missing = stores.filter((store) => !store.code).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));

  console.log(`${stores.length} distributors: ${withCode.length} already have a code, ${missing.length} need one.`);
  for (const store of missing) console.log(`  ${store.name} (${store.city || "-"})`);
  if (!apply) return console.log("\nDRY RUN - nothing changed. Add --apply to give them codes.");

  for (const store of missing) {
    const code = await nextDistributorCode();
    const updates: Record<string, unknown> = { [`stores/${store.id}/code`]: code };
    if ((await adminDb.ref(`distributors/${store.id}`).get()).exists()) updates[`distributors/${store.id}/code`] = code;
    await adminDb.ref().update(updates);
    console.log(`DONE  ${code}  ${store.name}`);
  }
}
main().then(() => process.exit(0)).catch((e) => { console.error("Script error:", e instanceof Error ? e.message : e); process.exit(1); });
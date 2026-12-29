// READ-ONLY: why can't this ASM see distributors? Run: npx tsx scripts/asm-check.ts 8889223333
import { loadEnvConfig } from "@next/env";
loadEnvConfig(process.cwd());

async function main() {
  const { adminDb } = await import("../src/lib/db/admin");
  const { normalizePhoneNumber } = await import("../src/lib/auth/phone");
  const { findUserByPhone } = await import("../src/lib/services/user-service");
  const { territoryIds, territoryMatchesResource } = await import("../src/lib/auth/authorization");

  const asm = await findUserByPhone(normalizePhoneNumber(process.argv[2] || "8889223333"));
  if (!asm) return console.log("FAIL No user with this phone");
  console.log("ASM:", asm.displayName, "| role:", asm.role, "| approval:", asm.approvalStatus, "| active:", asm.isActive);
  console.log("districtId field:", JSON.stringify(asm.districtId ?? null));
  console.log("locations:", JSON.stringify(asm.locations ?? []));
  console.log("cfId:", asm.cfId ?? "(none)");
  console.log("Territory the app uses:", JSON.stringify(territoryIds(asm)));

  const stores = Object.values(((await adminDb.ref("stores").get()).val() as Record<string, any>) ?? {}).filter((s) => s.type === "DISTRIBUTOR");
  console.log(`\nDistributor stores: ${stores.length}`);
  for (const s of stores) {
    const visible = s.isActive && s.approvalStatus === "APPROVED" && territoryMatchesResource(asm, s.districtId);
    console.log(`${visible ? "OK  " : "NO  "} "${s.name}" district=${JSON.stringify(s.districtId)} active=${s.isActive} approval=${s.approvalStatus}`);
  }
  console.log("\nDone. Nothing was changed.");
}
main().then(() => process.exit(0)).catch((e) => { console.error("Script error:", e instanceof Error ? e.message : e); process.exit(1); });
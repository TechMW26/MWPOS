// READ-ONLY: why can't the distributor see a new order? Run: npx tsx scripts/order-check.ts 8305550701
import { loadEnvConfig } from "@next/env";
loadEnvConfig(process.cwd());

async function main() {
  const { adminDb } = await import("../src/lib/db/admin");
  const { normalizePhoneNumber } = await import("../src/lib/auth/phone");
  const { findUserByPhone } = await import("../src/lib/services/user-service");

  const dist = await findUserByPhone(normalizePhoneNumber(process.argv[2] || "8305550701"));
  if (!dist) return console.log("FAIL No user with this phone");
  const memberships = ((await adminDb.ref(`userStoreMemberships/${dist.uid}`).get()).val() as Record<string, unknown>) ?? {};
  const myStores = Object.keys(memberships);
  const stores = ((await adminDb.ref("stores").get()).val() as Record<string, any>) ?? {};
  const users = ((await adminDb.ref("users").get()).val() as Record<string, any>) ?? {};
  const storeName = (id: string) => stores[id]?.name ?? "(no such store)";

  console.log("Distributor:", dist.displayName, "| role:", dist.role, "| uid:", dist.uid);
  console.log("Linked stores:", myStores.length ? myStores.map((id) => `${storeName(id)} [${id.slice(0, 8)}]`).join(", ") : "NONE");

  const sameName = Object.values(stores).filter((s: any) => s.type === "DISTRIBUTOR" && myStores.some((id) => stores[id]?.name?.trim().toLowerCase() === s.name?.trim().toLowerCase()) && !myStores.includes(s.id));
  if (sameName.length) console.log("WARN Other store(s) with the SAME name (not linked to this distributor):", sameName.map((s: any) => `[${s.id.slice(0, 8)}]`).join(", "));

  const cutoff = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();
  const recent = Object.values(((await adminDb.ref("orders").orderByChild("createdAt").startAt(cutoff).get()).val() as Record<string, any>) ?? {})
    .sort((a: any, b: any) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, 10);

  console.log(`\nLatest ${recent.length} orders (last 3 days, all distributors):`);
  for (const o of recent as any[]) {
    const seen = myStores.includes(o.distributorId);
    const by = users[o.placedByUid];
    console.log(`${seen ? "VISIBLE " : "HIDDEN  "} #${String(o.id).slice(0, 8)} ${new Date(o.createdAt).toLocaleString("en-IN")} ${o.status} for "${storeName(o.distributorId)}" [${String(o.distributorId).slice(0, 8)}] by ${by?.displayName ?? "?"} (${by?.role ?? "?"})`);
    const steps = Object.values((o.statusHistory ?? {}) as Record<string, any>).sort((x: any, y: any) => Date.parse(x.changedAt) - Date.parse(y.changedAt));
    for (const h of steps) console.log(`           - ${new Date(h.changedAt).toLocaleTimeString("en-IN")} ${h.from ?? "start"} -> ${h.to} by ${users[h.changedBy]?.displayName ?? "?"}: ${h.notes ?? ""}`);
  }
  console.log("\nDone. Nothing was changed.");
}
main().then(() => process.exit(0)).catch((e) => { console.error("Script error:", e instanceof Error ? e.message : e); process.exit(1); });
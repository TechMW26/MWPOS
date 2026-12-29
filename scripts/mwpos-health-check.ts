// READ-ONLY: checks every link a distributor needs to place an order.
// Run: npx tsx scripts/mwpos-health-check.ts 8305550701
import { loadEnvConfig } from "@next/env";
loadEnvConfig(process.cwd());

const ok = (m: string) => console.log("OK  ", m);
const bad = (m: string) => console.log("FAIL", m);
const val = async <T>(db: any, path: string): Promise<T | null> => ((await db.ref(path).get()).val() as T) ?? null;

async function main() {
  const { adminDb } = await import("../src/lib/db/admin");
  const { normalizePhoneNumber } = await import("../src/lib/auth/phone");
  const { findUserByPhone } = await import("../src/lib/services/user-service");
  const { territoryMatchesResource } = await import("../src/lib/auth/authorization");

  const phone = normalizePhoneNumber(process.argv[2] || "8305550701");
  console.log(`\nChecking distributor ${phone}\n`);

  const user = await findUserByPhone(phone);
  if (!user) return bad("No user with this phone. Create it in Superadmin > Users.");
  (user.role === "DISTRIBUTOR" ? ok : bad)(`User "${user.displayName}" role=${user.role}`);
  (user.isActive ? ok : bad)(`User active=${user.isActive}`);

  const memberships = (await val<Record<string, unknown>>(adminDb, `userStoreMemberships/${user.uid}`)) ?? {};
  const stores = (await Promise.all(Object.keys(memberships).map((id) => val<any>(adminDb, `stores/${id}`)))).filter(Boolean);
  const distStores = stores.filter((s) => s.type === "DISTRIBUTOR");
  if (!distStores.length) return bad("User is not linked to any Distributor store. Superadmin > Distributors: set this user as owner.");
  for (const s of distStores) {
    (s.isActive && s.approvalStatus === "APPROVED" ? ok : bad)(`Store "${s.name}" active=${s.isActive} approval=${s.approvalStatus}`);
    (s.districtId ? ok : bad)(`Store district=${s.districtId ?? "(none)"}`);
  }
  const store = distStores[0];

  const allUsers = Object.values((await val<Record<string, any>>(adminDb, "users")) ?? {});
  const asms = allUsers.filter((u) => u.role === "ASM" && u.isActive && u.approvalStatus === "APPROVED" && territoryMatchesResource(u, store.districtId));
  asms.length ? ok(`Approved ASMs in district: ${asms.map((a) => a.displayName || a.phone).join(", ")}`) : bad("No approved, active ASM covers this district (Superadmin > ASMs).");
  const cfIds = user.cfId ? [user.cfId] : Array.from(new Set(asms.map((a) => a.cfId).filter(Boolean)));
  if (cfIds.length !== 1) return bad(cfIds.length ? `Multiple C&Fs match (${cfIds.length}) - assign one only.` : "No C&F assigned to those ASMs (Superadmin > ASMs: set C&F).");
  const cf = allUsers.find((u) => u.uid === cfIds[0]);
  (cf && cf.role === "C_AND_F" && cf.isActive ? ok : bad)(`C&F: ${cf ? `${cf.displayName || cf.phone} role=${cf.role} active=${cf.isActive}` : "user missing"}`);

  const allStores = Object.values((await val<Record<string, any>>(adminDb, "stores")) ?? {});
  const warehouses = allStores.filter((s) => s.type === "DISTRIBUTION" && (s.ownerUid === cfIds[0] || s.managerUid === cfIds[0]));
  const good = warehouses.filter((s) => s.isActive && s.approvalStatus === "APPROVED");
  if (!good.length) return bad(warehouses.length ? "C&F warehouse exists but is not Active+Approved." : "C&F has no warehouse (DISTRIBUTION store with C&F as owner/manager).");
  ok(`Warehouse: "${good[0].name}"`);

  const skus = Object.entries((await val<Record<string, any>>(adminDb, "productSkus")) ?? {});
  const sellable = skus.filter(([, s]) => s.isActive && s.sellingPrice > 0);
  (sellable.length ? ok : bad)(`Active SKUs with price: ${sellable.length} of ${skus.length}`);

  const balances = (await val<Record<string, any>>(adminDb, `inventoryBalances/${good[0].id}`)) ?? {};
  const inStock = sellable.filter(([id]) => (balances[id]?.onHand ?? 0) - (balances[id]?.reserved ?? 0) > 0);
  (inStock.length ? ok : bad)(`SKUs in stock at warehouse: ${inStock.length}${inStock.length ? "" : " - add stock in Superadmin > Inventory"}`);

  console.log("\nDone. Nothing was changed.");
}

main().then(() => process.exit(0)).catch((e) => { console.error("\nScript error:", e instanceof Error ? e.message : e); process.exit(1); });
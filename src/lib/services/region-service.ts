import { adminDb } from "@/lib/db/admin";
import { districtTerritoryKey, territoryIds } from "@/lib/auth/authorization";
import { listUsers } from "@/lib/services/user-service";
import { listStores } from "@/lib/services/store-service";
import { writeAuditLog } from "@/lib/services/audit-service";
import type { SessionData, User } from "@/types/models";

// Region = district ("state|district", lower-case). Rules:
//   one region has at most ONE ASM and ONE C&F;
//   one ASM / C&F may look after several regions.
// A C&F without its own regions (older accounts) is treated as covering the
// regions of the ASMs linked to it, so existing data keeps working.

export type RegionRole = "ASM" | "C_AND_F";
export type RegionConflict = { region: string; label: string; uid: string; name: string };

const OPEN_ORDER_STATUSES = ["PENDING_OTP", "PENDING_CF_APPROVAL", "OTP_VERIFIED"];

export function regionKeysOf(user: Pick<User, "districtId" | "locations">): string[] {
  return Array.from(new Set(territoryIds(user).map(districtTerritoryKey).filter((key): key is string => Boolean(key))));
}

function regionLabel(key: string, user?: Pick<User, "districtId" | "locations"> | null): string {
  const match = territoryIds(user ?? { districtId: null }).find((id) => districtTerritoryKey(id) === key);
  const [state, district] = (match ?? key).split("|");
  return [district, state].filter(Boolean).map((part) => part!.trim()).join(", ");
}

function live(user: User): boolean {
  return user.isActive !== false && user.approvalStatus !== "REJECTED";
}

async function loadPeople() {
  const [asms, cfs] = await Promise.all([listUsers({ role: "ASM" }), listUsers({ role: "C_AND_F" })]);
  return { asms: asms.filter(live), cfs: cfs.filter(live) };
}

function cfRegions(cf: User, asms: User[]): string[] {
  const own = regionKeysOf(cf);
  if (own.length) return own;
  return Array.from(new Set(asms.filter((asm) => asm.cfId === cf.uid).flatMap(regionKeysOf)));
}

// Who already holds these regions for this role (excluding one uid, e.g. the user being edited).
export async function findRegionConflicts(role: RegionRole, regionKeys: string[], excludeUid?: string | null): Promise<RegionConflict[]> {
  if (!regionKeys.length) return [];
  const { asms, cfs } = await loadPeople();
  const holders = role === "ASM"
    ? asms.map((asm) => ({ user: asm, regions: regionKeysOf(asm) }))
    : cfs.map((cf) => ({ user: cf, regions: cfRegions(cf, asms) }));
  const conflicts: RegionConflict[] = [];
  for (const holder of holders) {
    if (holder.user.uid === excludeUid) continue;
    for (const region of holder.regions) {
      if (!regionKeys.includes(region)) continue;
      // Older C&F without own regions: take the readable name from its ASM.
      const labelSource = regionKeysOf(holder.user).includes(region) ? holder.user : asms.find((asm) => asm.cfId === holder.user.uid && regionKeysOf(asm).includes(region));
      conflicts.push({ region, label: regionLabel(region, labelSource), uid: holder.user.uid, name: holder.user.displayName || holder.user.phone || "User" });
    }
  }
  return conflicts;
}

function withoutRegion(user: User, region: string): Partial<User> {
  const locations = (user.locations ?? []).filter((location) => districtTerritoryKey(location.districtId) !== region);
  const districtStillValid = user.districtId && districtTerritoryKey(user.districtId) !== region;
  return {
    locations,
    districtId: districtStillValid ? user.districtId : locations[0]?.districtId ?? null,
  };
}

// New ASM/C&F takes the conflicting regions over: the old holder loses them and
// everything in those regions moves to the new one.
export async function takeOverRegions(newUser: User, conflicts: RegionConflict[], session: SessionData) {
  const now = new Date().toISOString();
  const summary = { distributorsMoved: 0, asmsMoved: 0, ordersMoved: 0, removedFrom: [] as string[] };
  if (!conflicts.length) return summary;
  const regions = Array.from(new Set(conflicts.map((conflict) => conflict.region)));
  const oldIds = Array.from(new Set(conflicts.map((conflict) => conflict.uid)));
  // Everything is written in ONE database call at the end (one-by-one writes made big regions time out).
  const updates: Record<string, unknown> = {};

  // 1) Old holders lose those regions.
  const [olds, allStores] = await Promise.all([
    Promise.all(oldIds.map(async (oldId) => (await adminDb.ref(`users/${oldId}`).get()).val() as User | null)),
    listStores("DISTRIBUTOR"),
  ]);
  for (const old of olds) {
    if (!old) continue;
    let next: Pick<User, "districtId" | "locations"> = { districtId: old.districtId, locations: old.locations ?? [] };
    for (const region of conflicts.filter((conflict) => conflict.uid === old.uid).map((conflict) => conflict.region)) {
      next = withoutRegion({ ...old, ...next } as User, region) as typeof next;
    }
    updates[`users/${old.uid}/districtId`] = next.districtId ?? null;
    updates[`users/${old.uid}/locations`] = next.locations?.length ? next.locations : null;
    updates[`users/${old.uid}/updatedAt`] = now;
    summary.removedFrom.push(old.displayName || old.uid);
  }

  const stores = allStores.filter((store) => regions.includes(districtTerritoryKey(store.districtId) ?? ""));

  if (newUser.role === "ASM") {
    // 2a) Every distributor of the region now belongs to the new ASM.
    const moving = stores.filter((store) => store.asmId !== newUser.uid);
    const distributorIds = new Set(moving.length ? Object.keys(((await adminDb.ref("distributors").get()).val() as Record<string, unknown> | null) ?? {}) : []);
    for (const store of stores) {
      if (store.asmId === newUser.uid) continue;
      updates[`stores/${store.id}/asmId`] = newUser.uid;
      updates[`stores/${store.id}/updatedAt`] = now;
      if (distributorIds.has(store.id)) {
        updates[`distributors/${store.id}/asmId`] = newUser.uid;
        updates[`distributors/${store.id}/updatedAt`] = now;
      }
      summary.distributorsMoved += 1;
    }
  } else {
    // 2b) ASMs of the region report to the new C&F; open orders follow.
    const { asms } = await loadPeople();
    for (const asm of asms) {
      if (asm.cfId === newUser.uid) continue;
      const inRegion = regionKeysOf(asm).some((key) => regions.includes(key));
      if (inRegion && (!asm.cfId || oldIds.includes(asm.cfId))) {
        updates[`users/${asm.uid}/cfId`] = newUser.uid;
        updates[`users/${asm.uid}/updatedAt`] = now;
        summary.asmsMoved += 1;
      }
    }
    const storeIds = new Set(stores.map((store) => store.id));
    const snaps = await Promise.all(oldIds.map((oldId) => adminDb.ref("orders").orderByChild("cfId").equalTo(oldId).once("value")));
    for (const snap of snaps) {
      const orders = (snap.val() ?? {}) as Record<string, { id?: string; status?: string; distributorId?: string }>;
      for (const [key, order] of Object.entries(orders)) {
        if (!order || !OPEN_ORDER_STATUSES.includes(order.status ?? "") || !storeIds.has(order.distributorId ?? "")) continue;
        updates[`orders/${order.id || key}/cfId`] = newUser.uid;
        updates[`orders/${order.id || key}/updatedAt`] = now;
        summary.ordersMoved += 1;
      }
    }
  }

  if (Object.keys(updates).length) await adminDb.ref().update(updates);
  if (summary.distributorsMoved || summary.asmsMoved || summary.ordersMoved) {
    await writeAuditLog({ actorId: session.uid, action: "STORE_UPDATED", entityType: "USER", entityId: newUser.uid, before: { from: oldIds }, after: summary }).catch(() => {});
  }
  return summary;
}

// Link the new person to the other role in the same regions.
export async function autoLinkRegion(newUser: User) {
  const regions = regionKeysOf(newUser);
  if (!regions.length) return { linked: 0 };
  const { asms, cfs } = await loadPeople();
  const now = new Date().toISOString();
  if (newUser.role === "ASM") {
    if (newUser.cfId) return { linked: 0 };
    const cf = cfs.find((candidate) => cfRegions(candidate, asms.filter((asm) => asm.uid !== newUser.uid)).some((key) => regions.includes(key)));
    if (!cf) return { linked: 0 };
    await adminDb.ref(`users/${newUser.uid}`).update({ cfId: cf.uid, updatedAt: now });
    return { linked: 1, cfName: cf.displayName };
  }
  const updates: Record<string, unknown> = {};
  for (const asm of asms) {
    if (asm.cfId) continue;
    if (regionKeysOf(asm).some((key) => regions.includes(key))) {
      updates[`users/${asm.uid}/cfId`] = newUser.uid;
      updates[`users/${asm.uid}/updatedAt`] = now;
    }
  }
  const linked = Object.keys(updates).length / 2;
  if (linked) await adminDb.ref().update(updates);
  return { linked };
}

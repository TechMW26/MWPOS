// ============================================================
// Store Service — Create and manage stores
// ============================================================

import { notifyDistributorAdded, planNewDistributor } from "@/lib/services/distributor-approval-service";
import { adminDb } from "@/lib/db/admin";
import { v4 as uuidv4 } from "uuid";
import { writeAuditLog } from "./audit-service";
import { findOrCreateCustomerOwner } from "./user-service";
import type { Store, SessionData, UserDistributorMembership } from "@/types/models";
import type { StoreType } from "@/types";
import { asmCoversStore, districtTerritoryKey } from "@/lib/auth/authorization";
import { nextDistributorCode } from "./distributor-code";
import type { DistributorOnboarding } from "@/lib/distributor-onboarding";

interface CreateStoreInput {
  name: string;
  type: StoreType;
  districtId?: string | null;
  address: string;
  city: string;
  state: string;
  pincode: string;
  phone: string;
  email?: string | null;
  gstin?: string | null;
  ownerUid?: string | null;
  ownerEmail?: string | null;
  ownerPhone?: string | null;
  ownerName?: string | null;
  logoUrl?: string | null;
  onboarding?: DistributorOnboarding | null;
  altPhone?: string | null;
}

export async function createStore(input: CreateStoreInput, session: SessionData): Promise<Store> {
  const storeId = uuidv4();
  const now = new Date().toISOString();

  const isAdminCreator = session.role === "ADMIN" || session.role === "SUPERADMIN";
  const autoApproved = input.type === "DISTRIBUTION" || isAdminCreator;
  // Who confirms a new distributor + which ASM it belongs to.
  const plan = input.type === "DISTRIBUTOR" ? await planNewDistributor(session, input.districtId) : null;
  const owner = await findOrCreateCustomerOwner({
    ownerUid: input.ownerUid,
    email: input.ownerEmail,
    phone: input.ownerPhone ?? (input.type === "DISTRIBUTOR" ? input.phone : null),
    displayName: input.ownerName || input.name,
    role: input.type === "DISTRIBUTOR" ? "DISTRIBUTOR" : undefined,
  });

  const store: Store = {
    id: storeId,
    name: input.name,
    type: input.type,
    districtId: input.districtId ?? null,
    territoryKey: districtTerritoryKey(input.districtId),
    code: input.type === "DISTRIBUTOR" ? await nextDistributorCode() : null,
    // ASM-added: that ASM. Admin / C&F added: the region's ASM.
    asmId: plan?.asmId ?? null,
    approvalBy: plan?.approvalBy ?? null,
    approvalCfId: plan?.approvalCfId ?? null,
    createdByRole: plan?.createdByRole ?? session.role,
    createdByName: plan?.createdByName ?? null,
    onboarding: input.type === "DISTRIBUTOR" ? input.onboarding ?? null : null,
    ownerUid: owner?.uid ?? null,
    managerUid: null,
    logoUrl: input.logoUrl ?? null,
    address: input.address,
    city: input.city,
    state: input.state,
    pincode: input.pincode,
    phone: input.phone,
    altPhone: input.altPhone ?? null,
    email: input.email ?? null,
    gstin: input.gstin ?? null,
    approvalStatus: plan ? plan.approvalStatus : autoApproved ? "APPROVED" : "PENDING",
    isActive: true,
    createdBy: session.uid,
    createdAt: now,
    updatedAt: now,
  };

  const creatorMembership: UserDistributorMembership = {
    uid: session.uid,
    distributorId: storeId,
    role: "CREATOR",
    joinedAt: now,
  };

  const updates: Record<string, unknown> = {
    [`stores/${storeId}`]: store,
    [`storeMembers/${storeId}/${session.uid}`]: creatorMembership,
    [`userStoreMemberships/${session.uid}/${storeId}`]: creatorMembership,
  };

  if (owner) {
    const ownerMembership: UserDistributorMembership = {
      uid: owner.uid,
      distributorId: storeId,
      role: "OWNER",
      joinedAt: now,
    };
    updates[`storeMembers/${storeId}/${owner.uid}`] = ownerMembership;
    updates[`userStoreMemberships/${owner.uid}/${storeId}`] = ownerMembership;
  }

  if (input.type === "DISTRIBUTOR") {
    updates[`distributors/${storeId}`] = {
      ...store,
      districtId: input.districtId ?? "",
    };
  }

  await adminDb.ref().update(updates);

  await writeAuditLog({
    actorId: session.uid,
    action: "STORE_CREATED",
    entityType: "STORE",
    entityId: storeId,
    after: { name: store.name, type: store.type },
  });

  if (store.type === "DISTRIBUTOR") await notifyDistributorAdded(store);
  return store;
}

export async function getStore(storeId: string): Promise<Store | null> {
  const snap = await adminDb.ref(`stores/${storeId}`).get();
  if (!snap.exists()) return null;
  return snap.val() as Store;
}

export async function listStores(type?: StoreType): Promise<Store[]> {
  let query = adminDb.ref("stores") as unknown as { orderByChild(child: string): { equalTo(value: string): { once(event: string): ReturnType<typeof adminDb.ref> } } };
  if (type) {
    query = query.orderByChild("type").equalTo(type) as unknown as typeof query;
  }
  const snap = await (query as unknown as ReturnType<typeof adminDb.ref>).once("value");
  if (!snap.exists()) return [];
  return Object.values(snap.val() as Record<string, Store>);
}

export async function listStoresByIds(ids: string[], type?: StoreType): Promise<Store[]> {
  const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
  if (!uniqueIds.length) return [];
  const stores = (await Promise.all(uniqueIds.map(async (id) => {
    const snapshot = await adminDb.ref(`stores/${id}`).get();
    return snapshot.exists() ? snapshot.val() as Store : null;
  }))).filter((store): store is Store => Boolean(store));
  return type ? stores.filter((store) => store.type === type) : stores;
}

// Stores the given ASMs cover: assigned to them, or unassigned and in their district.
export async function listStoresForAsms(
  asms: Array<Pick<SessionData, "uid" | "districtId" | "locations">>,
  type?: StoreType
): Promise<Store[]> {
  if (!asms.length) return [];
  const stores = await listStores(type);
  return stores.filter((store) => asms.some((asm) => asmCoversStore(asm, store)));
}

export async function listStoresByDistricts(
  districtIds: Array<string | null | undefined>,
  type?: StoreType
): Promise<Store[]> {
  const keys = Array.from(new Set(
    districtIds.map(districtTerritoryKey).filter((key): key is string => Boolean(key))
  ));
  if (!keys.length) return [];
  const snapshots = await Promise.all(
    keys.map((key) => adminDb.ref("stores").orderByChild("territoryKey").equalTo(key).get())
  );
  const storesById = new Map<string, Store>();
  for (const snapshot of snapshots) {
    const records = (snapshot.val() as Record<string, Store> | null) ?? {};
    for (const store of Object.values(records)) storesById.set(store.id, store);
  }
  const stores = Array.from(storesById.values());
  return type ? stores.filter((store) => store.type === type) : stores;
}

export async function updateStore(storeId: string, updates: Partial<Store>, session: SessionData): Promise<void> {
  const snap = await adminDb.ref(`stores/${storeId}`).get();
  if (!snap.exists()) throw new Error("Store not found");

  const before = snap.val() as Store;
  const normalizedUpdates = updates.districtId !== undefined
    ? { ...updates, territoryKey: districtTerritoryKey(updates.districtId) }
    : updates;

  await adminDb.ref(`stores/${storeId}`).update({
    ...normalizedUpdates,
    updatedAt: new Date().toISOString(),
  });

  const distributorSnap = await adminDb.ref(`distributors/${storeId}`).get();
  if (distributorSnap.exists()) {
    await adminDb.ref(`distributors/${storeId}`).update({
      ...normalizedUpdates,
      updatedAt: new Date().toISOString(),
    });
  }

  await writeAuditLog({
    actorId: session.uid,
    action: "STORE_UPDATED",
    entityType: "STORE",
    entityId: storeId,
    before: { name: before.name },
    after: { ...updates },
  });
}

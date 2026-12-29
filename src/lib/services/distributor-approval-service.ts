import { v4 as uuidv4 } from "uuid";
import { adminDb } from "@/lib/db/admin";
import { getFirebaseAdminMessaging } from "@/lib/firebase/admin-auth";
import { territoryMatchesResource } from "@/lib/auth/authorization";
import { listUsers } from "@/lib/services/user-service";
import { writeAuditLog } from "@/lib/services/audit-service";
import type { SessionData, Store, User } from "@/types/models";

// Who adds a distributor decides who confirms it:
//   Admin adds  -> active at once, region ASM + C&F are told
//   ASM adds    -> its C&F confirms (Admin if the ASM has no C&F)
//   C&F adds    -> Admin confirms

export class DistributorApprovalError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

const live = (user: User | null | undefined): user is User => Boolean(user && user.isActive !== false && user.approvalStatus !== "REJECTED" && user.approvalStatus !== "PENDING");

async function getUser(uid: string | null | undefined): Promise<User | null> {
  if (!uid) return null;
  return (await adminDb.ref(`users/${uid}`).get()).val() as User | null;
}

// ASMs and C&Fs who look after this district (region rule: normally 1 + 1).
export async function regionTeamFor(districtId: string | null | undefined) {
  const [asms, cfs] = await Promise.all([listUsers({ role: "ASM" }), listUsers({ role: "C_AND_F" })]);
  const regionAsms = asms.filter(live).filter((asm) => territoryMatchesResource(asm, districtId));
  const cfIds = new Set(regionAsms.map((asm) => asm.cfId).filter(Boolean));
  const regionCfs = cfs.filter(live).filter((cf) => cfIds.has(cf.uid) || territoryMatchesResource(cf, districtId));
  return { asms: regionAsms, cfs: regionCfs };
}

// C&F covers a district through its own region or any of its ASMs.
export async function cfCoversDistrict(cfUid: string, districtId: string | null | undefined): Promise<boolean> {
  const cf = await getUser(cfUid);
  if (!cf || cf.role !== "C_AND_F") return false;
  if (territoryMatchesResource(cf, districtId)) return true;
  const asms = Object.values(((await adminDb.ref("users").orderByChild("cfId").equalTo(cfUid).get()).val() as Record<string, User> | null) ?? {});
  return asms.filter((user) => user.role === "ASM" && user.isActive !== false).some((asm) => territoryMatchesResource(asm, districtId));
}

// Districts a person can add distributors in (for the Add form).
export async function addableDistricts(session: SessionData): Promise<Array<{ state: string; district: string }>> {
  const me = await getUser(session.uid);
  if (!me) return [];
  let owners: User[] = [me];
  if (me.role === "C_AND_F") {
    const asms = Object.values(((await adminDb.ref("users").orderByChild("cfId").equalTo(me.uid).get()).val() as Record<string, User> | null) ?? {});
    owners = [me, ...asms.filter((user) => user.role === "ASM" && user.isActive !== false)];
  }
  const seen = new Map<string, { state: string; district: string }>();
  for (const owner of owners) {
    const ids = (owner.locations ?? []).map((location) => location.districtId).filter(Boolean) as string[];
    for (const id of ids.length ? ids : owner.districtId ? [owner.districtId] : []) {
      const [state, district] = id.split("|").map((part) => part.trim());
      if (state && district) seen.set(`${state}|${district}`.toLowerCase(), { state, district });
    }
  }
  return Array.from(seen.values()).sort((a, b) => `${a.state}${a.district}`.localeCompare(`${b.state}${b.district}`));
}

export type NewDistributorPlan = {
  approvalStatus: "APPROVED" | "PENDING";
  approvalBy: "C_AND_F" | "ADMIN" | null;
  approvalCfId: string | null;
  asmId: string | null;
  createdByRole: string;
  createdByName: string;
};

export async function planNewDistributor(session: SessionData, districtId: string | null | undefined): Promise<NewDistributorPlan> {
  const me = await getUser(session.uid);
  const createdByName = me?.displayName || session.displayName || me?.phone || "User";
  const base = { createdByRole: session.role, createdByName };
  if (session.role === "ASM") {
    const cf = await getUser(me?.cfId ?? session.cfId);
    const hasCf = live(cf) && cf.role === "C_AND_F";
    return { ...base, approvalStatus: "PENDING", approvalBy: hasCf ? "C_AND_F" : "ADMIN", approvalCfId: hasCf ? cf.uid : null, asmId: session.uid };
  }
  const team = await regionTeamFor(districtId);
  const asmId = team.asms.length === 1 ? team.asms[0]!.uid : null;
  if (session.role === "ADMIN" || session.role === "SUPERADMIN") return { ...base, approvalStatus: "APPROVED", approvalBy: null, approvalCfId: null, asmId };
  // C&F (or anyone else, e.g. a distributor signing up) -> Admin confirms.
  return { ...base, approvalStatus: "PENDING", approvalBy: "ADMIN", approvalCfId: null, asmId };
}

// ---- notifications --------------------------------------------------------

function linkFor(user: User, storeId: string): string {
  switch (user.role) {
    case "ASM": return `/asm/distributors/${storeId}`;
    case "C_AND_F": return `/cf/distributors?focus=${storeId}`;
    case "ADMIN": return `/admin/distributors?focus=${storeId}`;
    case "SUPERADMIN": return `/superadmin/stores?focus=${storeId}`;
    default: return "/";
  }
}

async function tell(users: User[], storeId: string, title: string, body: string, type: "INFO" | "WARNING" = "INFO") {
  const unique = Array.from(new Map(users.filter(Boolean).map((user) => [user.uid, user])).values());
  const now = new Date().toISOString();
  await Promise.all(unique.map(async (user) => {
    try {
      const link = linkFor(user, storeId);
      const id = uuidv4();
      await adminDb.ref(`notifications/${user.uid}/${id}`).set({ id, uid: user.uid, title, body, type, read: false, link, createdAt: now });
      const tokenRecord = (user as User & { fcmTokens?: Record<string, { token?: string }> }).fcmTokens || {};
      const tokens = Array.from(new Set(Object.values(tokenRecord).map((entry) => entry?.token).filter((token): token is string => Boolean(token)))).slice(0, 500);
      if (!tokens.length) return;
      const tag = `distributor-${storeId}`;
      await getFirebaseAdminMessaging().sendEachForMulticast({
        tokens,
        notification: { title, body },
        data: { storeId, click_action: link, type: "DISTRIBUTOR", tag },
        android: { priority: "high", notification: { sound: "default", tag } },
        apns: { payload: { aps: { sound: "default" } } },
        webpush: { notification: { tag, renotify: true, icon: "/MW_POS.png", badge: "/MW_POS.png" }, fcmOptions: { link } },
      });
    } catch (error) {
      console.error("[Distributor] notify failed:", error instanceof Error ? error.message : error);
    }
  }));
  return unique.length;
}

async function admins(): Promise<User[]> {
  return (await listUsers({ role: "ADMIN" })).filter((user) => user.isActive !== false);
}

const place = (store: Store) => [store.city, store.state].filter(Boolean).join(", ");
const label = (store: Store) => `${store.name}${store.code ? ` (${store.code})` : ""}`;

// Never throws: adding a distributor must not fail because of an alert.
export async function notifyDistributorAdded(store: Store): Promise<number> {
  try {
    const by = store.createdByName || "Someone";
    if (store.approvalStatus === "APPROVED") {
      const team = await regionTeamFor(store.districtId);
      return await tell([...team.asms, ...team.cfs], store.id, "New distributor in your region", `${label(store)} \u00B7 ${place(store)} \u00B7 added by Admin`);
    }
    if (store.approvalBy === "C_AND_F" && store.approvalCfId) {
      const cf = await getUser(store.approvalCfId);
      return cf ? await tell([cf], store.id, "Confirm new distributor", `${by} (ASM) added ${label(store)} \u00B7 ${place(store)}. Please confirm.`) : 0;
    }
    const role = store.createdByRole === "C_AND_F" ? "C&F" : store.createdByRole === "ASM" ? "ASM" : "";
    return await tell(await admins(), store.id, "Confirm new distributor", `${by}${role ? ` (${role})` : ""} added ${label(store)} \u00B7 ${place(store)}. Please confirm.`);
  } catch (error) {
    console.error("[Distributor] notifyDistributorAdded failed:", error instanceof Error ? error.message : error);
    return 0;
  }
}

export async function decideDistributor(storeId: string, decision: "APPROVED" | "REJECTED", reason: string | null, session: SessionData): Promise<Store> {
  const store = (await adminDb.ref(`stores/${storeId}`).get()).val() as Store | null;
  if (!store || store.type !== "DISTRIBUTOR") throw new DistributorApprovalError("Distributor not found", 404);
  if (store.approvalStatus !== "PENDING") throw new DistributorApprovalError(store.approvalStatus === "APPROVED" ? "This distributor is already confirmed" : "This distributor was already rejected", 409);
  const isAdmin = session.role === "ADMIN" || session.role === "SUPERADMIN";
  const isItsCf = session.role === "C_AND_F" && store.approvalBy === "C_AND_F" && store.approvalCfId === session.uid;
  if (!isAdmin && !isItsCf) throw new DistributorApprovalError("You can't confirm this distributor", 403);
  const cleanReason = decision === "REJECTED" ? (reason?.trim().slice(0, 120) || "Not approved") : null;

  const me = await getUser(session.uid);
  const now = new Date().toISOString();
  const changes = {
    approvalStatus: decision,
    approvalBy: decision === "APPROVED" ? null : store.approvalBy ?? null,
    rejectReason: cleanReason,
    decidedByName: me?.displayName || session.displayName || "User",
    decidedAt: now,
    updatedAt: now,
  };
  const updates: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(changes)) {
    updates[`stores/${storeId}/${key}`] = value;
    updates[`distributors/${storeId}/${key}`] = value;
  }
  await adminDb.ref().update(updates);
  await writeAuditLog({ actorId: session.uid, action: "STORE_UPDATED", entityType: "STORE", entityId: storeId, before: { approvalStatus: "PENDING" }, after: { approvalStatus: decision, rejectReason: cleanReason } });

  const updated = { ...store, ...changes } as Store;
  try {
    const creator = store.createdBy !== session.uid ? await getUser(store.createdBy) : null;
    const who = changes.decidedByName;
    if (decision === "APPROVED") {
      const team = await regionTeamFor(store.districtId);
      const assigned = store.asmId ? await getUser(store.asmId) : null;
      const people = [...team.asms.filter((asm) => !store.asmId || asm.uid === store.asmId), ...team.cfs, ...(assigned ? [assigned] : []), ...(creator ? [creator] : [])].filter((user) => user.uid !== session.uid);
      await tell(people, storeId, "Distributor confirmed", `${label(updated)} \u00B7 ${place(updated)} is now active (confirmed by ${who})`);
    } else if (creator) {
      await tell([creator], storeId, "Distributor not approved", `${label(updated)} \u00B7 ${cleanReason} (by ${who})`, "WARNING");
    }
  } catch (error) {
    console.error("[Distributor] decision notify failed:", error instanceof Error ? error.message : error);
  }
  return updated;
}

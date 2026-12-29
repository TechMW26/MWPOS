import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { asmCoversStore, requireRole, territoryMatchesResource } from "@/lib/auth/authorization";
import { listStores, listStoresByIds, listStoresForAsms, createStore, updateStore } from "@/lib/services/store-service";
import { createStoreSchema } from "@/lib/validation/schemas";
import { parseOnboarding, type DistributorOnboarding } from "@/lib/distributor-onboarding";
import { normalizePhoneNumber } from "@/lib/auth/phone";
import { adminDb } from "@/lib/db/admin";
import { cfCoversDistrict, decideDistributor, DistributorApprovalError } from "@/lib/services/distributor-approval-service";
import type { Store, User, UserDistributorMembership } from "@/types/models";

export async function GET(request: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const requestedType = searchParams.get("type");
  const type = (requestedType === "CUSTOMER" ? "DISTRIBUTOR" : requestedType) as "DISTRIBUTION" | "DISTRIBUTOR" | null;
  const mine = searchParams.get("mine") === "1";

  let stores = session.role === "DISTRIBUTOR"
    ? await listStoresByIds(session.distributorIds.length ? session.distributorIds : session.storeIds, type ?? undefined)
    : session.role === "ASM"
      ? await listStoresForAsms([session], type ?? undefined)
      : session.role === "C_AND_F" ? [] : await listStores(type ?? undefined);
  if (session.role === "ASM") {
    stores = stores.filter((store) => asmCoversStore(session, store));
  } else if (session.role === "C_AND_F") {
    const usersSnap = await adminDb.ref("users").orderByChild("cfId").equalTo(session.uid).get();
    const users = (usersSnap.val() as Record<string, User> | null) || {};
    const asms = Object.values(users).filter((user) => user.role === "ASM" && user.cfId === session.uid);
    const [territoryStores, ownedStores, allStores] = await Promise.all([
      listStoresForAsms(asms, type ?? undefined),
      listStoresByIds(session.storeIds, type ?? undefined),
      listStores(type ?? undefined),
    ]);
    // Also the C&F's own region, what it added, and what it has to confirm.
    const ownRegion = allStores.filter((store) => territoryMatchesResource(session, store.districtId) || store.createdBy === session.uid || store.approvalCfId === session.uid);
    stores = Array.from(new Map([...territoryStores, ...ownedStores, ...ownRegion].map((store) => [store.id, store])).values());
  } else if (session.role === "DISTRIBUTOR") {
    const ids = session.distributorIds.length ? session.distributorIds : session.storeIds;
    stores = stores.filter((store) => ids.includes(store.id) || store.ownerUid === session.uid);
  }
  if (mine) {
    return NextResponse.json(stores.filter((store) => store.ownerUid === session.uid || session.storeIds.includes(store.id)));
  }
  return NextResponse.json(stores);
}

export async function POST(request: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });

  try {
    const body = await request.json();
    const parsed = createStoreSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ message: "Invalid data", errors: parsed.error.flatten() }, { status: 400 });
    }

    const isAdmin = session.role === "SUPERADMIN" || session.role === "ADMIN";
    if (!isAdmin && !["ASM", "C_AND_F", "DISTRIBUTOR"].includes(session.role)) {
      return NextResponse.json({ message: "Forbidden" }, { status: 403 });
    }
    if (!isAdmin && parsed.data.type !== "DISTRIBUTOR") {
      return NextResponse.json({ message: "Only administrators can create distribution warehouses" }, { status: 403 });
    }
    if (session.role === "ASM" && !territoryMatchesResource(session, parsed.data.districtId)) {
      return NextResponse.json({ message: "ASMs can only create distributors in their assigned district" }, { status: 403 });
    }
    if (session.role === "C_AND_F" && !(await cfCoversDistrict(session.uid, parsed.data.districtId))) {
      return NextResponse.json({ message: "You can only add distributors in your own region" }, { status: 403 });
    }

    // Admin / ASM forms send the onboarding checklist; when sent it must be complete.
    let onboarding: DistributorOnboarding | null = null;
    if (parsed.data.type === "DISTRIBUTOR" && parsed.data.onboarding !== undefined && parsed.data.onboarding !== null) {
      const checked = parseOnboarding(parsed.data.onboarding);
      if (!checked.ok) return NextResponse.json({ message: checked.message }, { status: 400 });
      onboarding = checked.value;
    }
    let altPhone: string | null = null;
    if (parsed.data.altPhone) {
      try { altPhone = normalizePhoneNumber(parsed.data.altPhone); } catch { return NextResponse.json({ message: "Alternate mobile number is not valid" }, { status: 400 }); }
    }
    const input = { ...parsed.data, onboarding, altPhone };
    const store = await createStore(session.role === "DISTRIBUTOR" ? { ...input, ownerUid: session.uid } : input, session);
    return NextResponse.json(store, { status: 201 });
  } catch (error) {
    return NextResponse.json({ message: error instanceof Error ? error.message : "Failed to create store" }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  requireRole(session, "ADMIN", "SUPERADMIN");

  try {
    const body = await request.json();
    const { storeId, ...updates } = body;

    if (!storeId) {
      return NextResponse.json({ message: "storeId required" }, { status: 400 });
    }

    // Validate approvalStatus if provided
    if (updates.approvalStatus && !["APPROVED", "REJECTED"].includes(updates.approvalStatus)) {
      return NextResponse.json({ message: "Invalid approvalStatus" }, { status: 400 });
    }

    // Confirming / rejecting a new distributor goes through one place (it also sends alerts).
    if (updates.approvalStatus) {
      const current = (await adminDb.ref("stores/" + storeId).get()).val() as Store | null;
      if (current?.approvalStatus === "PENDING") {
        try {
          await decideDistributor(storeId, updates.approvalStatus, typeof updates.rejectReason === "string" ? updates.rejectReason : null, session);
        } catch (error) {
          if (error instanceof DistributorApprovalError) return NextResponse.json({ message: error.message }, { status: error.status });
          throw error;
        }
        delete updates.approvalStatus;
        delete updates.rejectReason;
        if (!Object.keys(updates).length) return NextResponse.json({ success: true });
      }
    }

    // Clean allowed fields
    const allowed: Record<string, unknown> = {};
    const editableFields = ["name", "districtId", "address", "city", "state", "pincode", "phone", "gstin", "ownerUid", "managerUid", "approvalStatus", "isActive"];
    for (const key of editableFields) {
      if (key in updates) allowed[key] = updates[key];
    }
    if ("altPhone" in updates) {
      const raw = typeof updates.altPhone === "string" ? updates.altPhone.trim() : "";
      if (!raw) allowed.altPhone = null;
      else {
        try { allowed.altPhone = normalizePhoneNumber(raw); } catch { return NextResponse.json({ message: "Alternate mobile number is not valid" }, { status: 400 }); }
      }
    }
    if ("onboarding" in updates && updates.onboarding !== null) {
      const checked = parseOnboarding(updates.onboarding);
      if (!checked.ok) return NextResponse.json({ message: checked.message }, { status: 400 });
      allowed.onboarding = checked.value;
    }

    await updateStore(storeId, allowed, session);

    // Sync manager membership
    if (updates.managerUid !== undefined) {
      const storeSnap = await adminDb.ref("stores/" + storeId).once("value");
      const store = storeSnap.val() as { managerUid?: string | null };

      // Remove old manager membership
      const membersSnap = await adminDb.ref("storeMembers/" + storeId).once("value");
      if (membersSnap.exists()) {
        const members = membersSnap.val() as Record<string, { role: string }>;
        for (const [uid, m] of Object.entries(members)) {
          if (m.role === "MANAGER" && uid !== updates.managerUid) {
            await adminDb.ref("storeMembers/" + storeId + "/" + uid).remove();
            await adminDb.ref("userStoreMemberships/" + uid + "/" + storeId).remove();
          }
        }
      }

      // Add new manager membership
      if (updates.managerUid && typeof updates.managerUid === "string") {
        const now = new Date().toISOString();
        const membership = { uid: updates.managerUid, storeId, role: "MANAGER", joinedAt: now };
        await adminDb.ref("storeMembers/" + storeId + "/" + updates.managerUid).set(membership);
        await adminDb.ref("userStoreMemberships/" + updates.managerUid + "/" + storeId).set(membership);
      }
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json({ message: error instanceof Error ? error.message : "Failed" }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  requireRole(session, "SUPERADMIN");

  try {
    const { searchParams } = new URL(request.url);
    const storeId = searchParams.get("storeId");
    if (!storeId) return NextResponse.json({ message: "storeId required" }, { status: 400 });

    await adminDb.ref("stores/" + storeId).remove();
    await adminDb.ref("distributors/" + storeId).remove();
    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json({ message: error instanceof Error ? error.message : "Failed" }, { status: 500 });
  }
}

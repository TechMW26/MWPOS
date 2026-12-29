import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { requireRole } from "@/lib/auth/authorization";
import { listUsers, updateUserRole, updateApprovalStatus, createUser, findUserByPhone } from "@/lib/services/user-service";
import { updateUserSchema } from "@/lib/validation/schemas";
import { adminDb } from "@/lib/db/admin";
import { normalizePhoneNumber } from "@/lib/auth/phone";
import { getFirebaseAdminAuth } from "@/lib/firebase/admin-auth";
import { autoLinkRegion, findRegionConflicts, regionKeysOf, takeOverRegions } from "@/lib/services/region-service";
import { listSalesRegions } from "@/lib/services/sales-region-service";
import { locationsForRegions, regionForDistrictId } from "@/lib/regions/region-types";
import type { User } from "@/types/models";

// Admin manages field users only. Superadmin / Admin accounts stay invisible to Admin.
const ADMIN_MANAGED_ROLES = ["ASM", "C_AND_F", "DISTRIBUTOR"];

export async function GET(request: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  const { searchParams } = new URL(request.url);
  const role = searchParams.get("role") as string | null;
  const approvalStatus = searchParams.get("approvalStatus") as string | null;
  let users = await listUsers({ role: role as never, approvalStatus: approvalStatus as never });
  if (session.role === "C_AND_F") {
    users = users.filter((user) => user.uid === session.uid || (user.role === "ASM" && user.cfId === session.uid));
  } else if (session.role === "ASM") {
    users = users.filter((user) => user.uid === session.uid || user.uid === session.cfId);
  } else if (session.role === "DISTRIBUTOR") {
    users = users.filter((user) => user.uid === session.uid);
  } else if (session.role === "ADMIN") {
    users = users.filter((user) => ADMIN_MANAGED_ROLES.includes(user.role));
  }
  return NextResponse.json(users.map(({ uid, email, phone, altPhone, displayName, role, approvalStatus, isActive, districtId, locations, cfId, createdAt, lastLoginAt }) => ({ uid, email, phone, altPhone: altPhone ?? null, displayName, role, approvalStatus, isActive, districtId, locations, cfId, createdAt, lastLoginAt })));
}

// Adding / editing people does several database steps; give it time instead of failing half-way.
export const maxDuration = 60;

export async function POST(request: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  requireRole(session, "SUPERADMIN", "ADMIN");

  const started = Date.now();
  const step = (label: string) => console.info(`[users.POST] ${label} +${Date.now() - started}ms`);
  try {
    const body = await request.json();
    const { email, phone, displayName, role, takeover } = body;
    let { districtId, locations } = body;

    // Alternate mobile (calls only). Checked here so a bad number never half-creates a user.
    let altPhone: string | null = null;
    if (typeof body.altPhone === "string" && body.altPhone.trim()) {
      try { altPhone = normalizePhoneNumber(body.altPhone); } catch { return NextResponse.json({ message: "Alternate mobile number is not valid" }, { status: 400 }); }
    }

    // ASM / C&F chosen by State -> Region: the region's districts become their territory.
    const regionIds: string[] = Array.isArray(body.regionIds) ? Array.from(new Set((body.regionIds as unknown[]).filter((item): item is string => typeof item === "string"))) : [];
    const regions = regionIds.length && (role === "ASM" || role === "C_AND_F") ? await listSalesRegions() : [];
    if (!phone) return NextResponse.json({ message: "Phone number required" }, { status: 400 });
    try { normalizePhoneNumber(String(phone)); } catch (error) { return NextResponse.json({ message: error instanceof Error ? error.message : "Mobile number is not valid" }, { status: 400 }); }
    if (regionIds.length && (role === "ASM" || role === "C_AND_F")) {
      const picked = regions.filter((item) => regionIds.includes(item.id));
      if (picked.length !== regionIds.length) return NextResponse.json({ message: "Choose a valid region" }, { status: 400 });
      locations = locationsForRegions(picked);
      districtId = locations[0]?.districtId ?? null;
    }

    if (!phone) return NextResponse.json({ message: "Phone number required" }, { status: 400 });
    if (!role) return NextResponse.json({ message: "Role required" }, { status: 400 });
    if (session.role === "ADMIN" && !ADMIN_MANAGED_ROLES.includes(role)) {
      return NextResponse.json({ message: "You can add ASM, C&F or Distributor users only" }, { status: 403 });
    }

    // One region = one ASM and one C&F. If someone already holds the region,
    // ask first (409); with takeover=true the new person replaces them there.
    const regionRole = role === "ASM" || role === "C_AND_F" ? role : null;
    const conflicts = regionRole
      ? await findRegionConflicts(regionRole, regionKeysOf({ districtId: districtId || null, locations: Array.isArray(locations) ? locations : undefined }))
      : [];
    step(`checked region (${conflicts.length} conflicts)`);
    if (conflicts.length && takeover !== true) {
      // Show the region name next to the district, e.g. "Malwa (Indore, Madhya Pradesh)".
      const allRegions = regions.length ? regions : await listSalesRegions().catch(() => []);
      const named = conflicts.map((conflict) => {
        const [state, district] = conflict.region.split("|");
        const region = regionForDistrictId(allRegions, `${state}|${district}`);
        return region ? { ...conflict, label: `${region.name} (${conflict.label})` } : conflict;
      });
      return NextResponse.json({ code: "REGION_TAKEN", role, conflicts: named, message: "This region already has one. Confirm to replace." }, { status: 409 });
    }

    const user = await createUser({
      email: email || null,
      phone,
      displayName: displayName || phone,
      role,
      districtId: districtId || null,
      locations: locations || undefined,
      createdByRole: session.role,
    });
    step("user created");
    if (altPhone) {
      await adminDb.ref(`users/${user.uid}`).update({ altPhone });
      (user as User & { altPhone?: string | null }).altPhone = altPhone;
    }

    let region: Record<string, unknown> | null = null;
    if (regionRole) {
      try {
        // Link first (a new ASM picks up the region's C&F while the old ASM still
        // shows it), then take the region over.
        const link = await autoLinkRegion(user);
        const moved = await takeOverRegions(user, conflicts, session);
        region = { ...moved, ...link };
      } catch (error) {
        region = { warning: error instanceof Error ? error.message : "Region linking failed" };
      }
    }

    step("done");
    return NextResponse.json({ ...user, region }, { status: 201 });
  } catch (error) {
    console.error("[users.POST] failed", Date.now() - started, "ms:", error instanceof Error ? error.message : error);
    return NextResponse.json({ message: error instanceof Error ? error.message : "Failed to create user" }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  requireRole(session, "SUPERADMIN", "ADMIN");
  try {
    const body = await request.json();
    const parsed = updateUserSchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ message: "Invalid data" }, { status: 400 });

    // Read the person once; every step below only runs when something really changed.
    const target = (await adminDb.ref(`users/${parsed.data.uid}`).get()).val() as User | null;
    if (!target) return NextResponse.json({ message: "User not found" }, { status: 404 });
    if (session.role === "ADMIN") {
      if (!ADMIN_MANAGED_ROLES.includes(target.role) || (parsed.data.role && !ADMIN_MANAGED_ROLES.includes(parsed.data.role))) {
        return NextResponse.json({ message: "You can edit ASM, C&F or Distributor users only" }, { status: 403 });
      }
    }

    const updates: Record<string, unknown> = { updatedAt: new Date().toISOString() };

    if (parsed.data.role && parsed.data.role !== target.role) {
      await updateUserRole(parsed.data.uid, parsed.data.role, session);
    }
    if (parsed.data.approvalStatus && parsed.data.approvalStatus !== target.approvalStatus) {
      await updateApprovalStatus(parsed.data.uid, parsed.data.approvalStatus, session);
    }
    if (parsed.data.displayName) {
      updates.displayName = parsed.data.displayName;
    }
    if (parsed.data.phone !== undefined) {
      if (!parsed.data.phone) throw new Error("Phone number cannot be removed");
      let phone: string;
      try { phone = normalizePhoneNumber(parsed.data.phone); } catch { return NextResponse.json({ message: "Mobile number is not valid" }, { status: 400 }); }
      let current: string | null = null;
      try { current = target.phone ? normalizePhoneNumber(target.phone) : null; } catch { current = null; }
      // Same number as before: nothing to do (no login account change).
      if (phone !== current) {
        const duplicateUser = await findUserByPhone(phone);
        if (duplicateUser && duplicateUser.uid !== parsed.data.uid) {
          return NextResponse.json({ message: "A user with this phone already exists" }, { status: 409 });
        }
        const firebaseAuth = getFirebaseAdminAuth();
        const codeOf = (error: unknown) => typeof error === "object" && error && "code" in error ? String((error as { code: unknown }).code) : "";
        let firebaseUid: string | null = null;
        try {
          if (target.firebaseUid) {
            await firebaseAuth.updateUser(target.firebaseUid, { phoneNumber: phone });
            firebaseUid = target.firebaseUid;
          }
        } catch (error) {
          if (codeOf(error) === "auth/phone-number-already-exists") {
            return NextResponse.json({ message: "This number is already used by another login" }, { status: 409 });
          }
          if (codeOf(error) !== "auth/user-not-found") throw error;
        }
        if (!firebaseUid) {
          // No real login account behind this user yet: find or make one for the new number.
          try {
            firebaseUid = (await firebaseAuth.getUserByPhoneNumber(phone)).uid;
          } catch (error) {
            if (codeOf(error) !== "auth/user-not-found") throw error;
            firebaseUid = (await firebaseAuth.createUser({ phoneNumber: phone, displayName: target.displayName })).uid;
          }
          updates.firebaseUid = firebaseUid;
        }
        updates.phone = phone;
      }
    }
    if (parsed.data.districtId !== undefined) {
      updates.districtId = parsed.data.districtId;
    }
    if (parsed.data.cfId !== undefined) {
      updates.cfId = parsed.data.cfId;
    }
    if (parsed.data.avatarUrl !== undefined) {
      updates.avatarUrl = parsed.data.avatarUrl;
    }
    if (parsed.data.isActive !== undefined) {
      updates.isActive = parsed.data.isActive;
    }
    if (parsed.data.altPhone !== undefined) {
      const raw = (parsed.data.altPhone ?? "").trim();
      if (!raw) updates.altPhone = null;
      else {
        try { updates.altPhone = normalizePhoneNumber(raw); } catch { return NextResponse.json({ message: "Alternate mobile number is not valid" }, { status: 400 }); }
      }
    }

    if (Object.keys(updates).length > 1) {
      await adminDb.ref(`users/${parsed.data.uid}`).update(updates);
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
    const uid = searchParams.get("uid");
    if (!uid) return NextResponse.json({ message: "User uid required" }, { status: 400 });
    if (uid === session.uid) return NextResponse.json({ message: "Cannot delete yourself" }, { status: 400 });

    const userSnap = await adminDb.ref(`users/${uid}`).get();
    const user = userSnap.exists() ? userSnap.val() as User : null;
    if (user?.firebaseUid) {
      try {
        await getFirebaseAdminAuth().deleteUser(user.firebaseUid);
      } catch (error) {
        // Some older users never had a login account: still remove the record.
        const code = typeof error === "object" && error && "code" in error ? String((error as { code: unknown }).code) : "";
        if (code !== "auth/user-not-found") throw error;
      }
    }
    await adminDb.ref().update({ [`users/${uid}`]: null, [`userStoreMemberships/${uid}`]: null });
    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json({ message: error instanceof Error ? error.message : "Failed" }, { status: 500 });
  }
}

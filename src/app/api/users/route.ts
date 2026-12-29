import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { requireRole } from "@/lib/auth/authorization";
import { listUsers, updateUserRole, updateApprovalStatus, createUser, findUserByPhone } from "@/lib/services/user-service";
import { updateUserSchema } from "@/lib/validation/schemas";
import { adminDb } from "@/lib/db/admin";
import { normalizePhoneNumber } from "@/lib/auth/phone";
import { getFirebaseAdminAuth } from "@/lib/firebase/admin-auth";
import { autoLinkRegion, findRegionConflicts, regionKeysOf, takeOverRegions } from "@/lib/services/region-service";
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
  return NextResponse.json(users.map(({ uid, email, phone, displayName, role, approvalStatus, isActive, districtId, locations, cfId, createdAt, lastLoginAt }) => ({ uid, email, phone, displayName, role, approvalStatus, isActive, districtId, locations, cfId, createdAt, lastLoginAt })));
}

export async function POST(request: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  requireRole(session, "SUPERADMIN", "ADMIN");

  try {
    const body = await request.json();
    const { email, phone, displayName, role, districtId, locations, takeover } = body;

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
    if (conflicts.length && takeover !== true) {
      return NextResponse.json({ code: "REGION_TAKEN", role, conflicts, message: "This region already has one. Confirm to replace." }, { status: 409 });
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

    return NextResponse.json({ ...user, region }, { status: 201 });
  } catch (error) {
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

    if (session.role === "ADMIN") {
      const target = (await adminDb.ref(`users/${parsed.data.uid}`).get()).val() as User | null;
      if (!target) return NextResponse.json({ message: "User not found" }, { status: 404 });
      if (!ADMIN_MANAGED_ROLES.includes(target.role) || (parsed.data.role && !ADMIN_MANAGED_ROLES.includes(parsed.data.role))) {
        return NextResponse.json({ message: "You can edit ASM, C&F or Distributor users only" }, { status: 403 });
      }
    }

    const updates: Record<string, unknown> = { updatedAt: new Date().toISOString() };

    if (parsed.data.role) {
      requireRole(session, "SUPERADMIN", "ADMIN");
      await updateUserRole(parsed.data.uid, parsed.data.role, session);
    }
    if (parsed.data.approvalStatus) {
      requireRole(session, "SUPERADMIN", "ADMIN");
      await updateApprovalStatus(parsed.data.uid, parsed.data.approvalStatus, session);
    }
    if (parsed.data.displayName) {
      updates.displayName = parsed.data.displayName;
    }
    if (parsed.data.phone !== undefined) {
      if (!parsed.data.phone) throw new Error("Phone number cannot be removed");
      const phone = normalizePhoneNumber(parsed.data.phone);
      const duplicateUser = await findUserByPhone(phone);
      if (duplicateUser && duplicateUser.uid !== parsed.data.uid) {
        throw new Error("A user with this phone already exists");
      }

      const userSnap = await adminDb.ref(`users/${parsed.data.uid}`).get();
      if (!userSnap.exists()) throw new Error("User not found");
      const user = userSnap.val() as User;
      const firebaseAuth = getFirebaseAdminAuth();
      let firebaseUid = user.firebaseUid;
      if (firebaseUid) {
        await firebaseAuth.updateUser(firebaseUid, { phoneNumber: phone });
      } else {
        try {
          firebaseUid = (await firebaseAuth.getUserByPhoneNumber(phone)).uid;
        } catch (error) {
          const code = typeof error === "object" && error && "code" in error ? String(error.code) : "";
          if (code !== "auth/user-not-found") throw error;
          firebaseUid = (await firebaseAuth.createUser({ phoneNumber: phone, displayName: user.displayName })).uid;
        }
        updates.firebaseUid = firebaseUid;
      }
      updates.phone = phone;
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
      await getFirebaseAdminAuth().deleteUser(user.firebaseUid);
    }
    await adminDb.ref(`users/${uid}`).remove();
    await adminDb.ref(`userStoreMemberships/${uid}`).remove();
    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json({ message: error instanceof Error ? error.message : "Failed" }, { status: 500 });
  }
}

import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { adminDb } from "@/lib/db/admin";
import { updateStore } from "@/lib/services/store-service";
import type { Store, User } from "@/types/models";

// Assign one distributor to one ASM (or remove the assignment with asmId: null).
// Assigned distributors are seen only by that ASM; unassigned ones still follow the district.
export async function POST(request: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  if (!["SUPERADMIN", "ADMIN"].includes(session.role)) return NextResponse.json({ message: "Only Admin or Superadmin can assign ASMs" }, { status: 403 });
  try {
    const body = await request.json().catch(() => null) as { storeId?: unknown; asmId?: unknown } | null;
    const storeId = typeof body?.storeId === "string" ? body.storeId : "";
    const asmId = typeof body?.asmId === "string" && body.asmId ? body.asmId : null;
    if (!storeId) return NextResponse.json({ message: "storeId is required" }, { status: 400 });
    const store = (await adminDb.ref(`stores/${storeId}`).get()).val() as Store | null;
    if (!store || store.type !== "DISTRIBUTOR") return NextResponse.json({ message: "Distributor not found" }, { status: 404 });
    if (asmId) {
      const asm = (await adminDb.ref(`users/${asmId}`).get()).val() as User | null;
      if (!asm || asm.role !== "ASM") return NextResponse.json({ message: "ASM not found" }, { status: 404 });
    }
    await updateStore(storeId, { asmId }, session);
    return NextResponse.json({ storeId, asmId });
  } catch (error) {
    console.error("[Stores] ASM assignment failed", error);
    return NextResponse.json({ message: error instanceof Error ? error.message : "Could not save the assignment" }, { status: 500 });
  }
}
import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { decideDistributor, DistributorApprovalError } from "@/lib/services/distributor-approval-service";

// C&F (for its ASMs) or Admin confirms / rejects a new distributor.
export async function POST(request: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  if (!["C_AND_F", "ADMIN", "SUPERADMIN"].includes(session.role)) return NextResponse.json({ message: "Forbidden" }, { status: 403 });
  try {
    const body = await request.json().catch(() => null) as { storeId?: unknown; decision?: unknown; reason?: unknown } | null;
    const storeId = typeof body?.storeId === "string" ? body.storeId : "";
    const decision = body?.decision === "APPROVED" || body?.decision === "REJECTED" ? body.decision : null;
    if (!storeId || !decision) return NextResponse.json({ message: "storeId and decision are required" }, { status: 400 });
    const store = await decideDistributor(storeId, decision, typeof body?.reason === "string" ? body.reason : null, session);
    return NextResponse.json({ success: true, store });
  } catch (error) {
    if (error instanceof DistributorApprovalError) return NextResponse.json({ message: error.message }, { status: error.status });
    return NextResponse.json({ message: error instanceof Error ? error.message : "Could not save" }, { status: 500 });
  }
}

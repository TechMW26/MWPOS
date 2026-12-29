import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { asmCoversStore } from "@/lib/auth/authorization";
import { getStore } from "@/lib/services/store-service";
import { getDistributorInsights } from "@/lib/services/distributor-insights";
import { cfCoversDistrict } from "@/lib/services/distributor-approval-service";

// One distributor's full order picture for its ASM (also open to Admin/Superadmin).
export async function GET(_request: Request, context: { params: Promise<{ storeId: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  if (!["ASM", "C_AND_F", "ADMIN", "SUPERADMIN"].includes(session.role)) return NextResponse.json({ message: "Forbidden" }, { status: 403 });

  try {
    const { storeId } = await context.params;
    const store = await getStore(storeId);
    if (!store || store.type !== "DISTRIBUTOR") return NextResponse.json({ message: "Distributor not found" }, { status: 404 });
    if (session.role === "ASM" && !asmCoversStore(session, store)) {
      return NextResponse.json({ message: "This distributor is not assigned to you" }, { status: 403 });
    }
    if (session.role === "C_AND_F" && store.createdBy !== session.uid && store.approvalCfId !== session.uid && !(await cfCoversDistrict(session.uid, store.districtId))) {
      return NextResponse.json({ message: "This distributor is not in your region" }, { status: 403 });
    }
    return NextResponse.json(await getDistributorInsights(store, session.role === "ASM" ? session.uid : null), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return NextResponse.json({ message: error instanceof Error ? error.message : "Could not load distributor" }, { status: 500 });
  }
}

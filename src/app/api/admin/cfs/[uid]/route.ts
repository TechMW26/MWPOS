import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { getCfProfile } from "@/lib/services/admin-insights-service";

// One C&F: regions, ASMs, all orders and payment history. Admin/Superadmin.
export async function GET(_request: Request, context: { params: Promise<{ uid: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  if (session.role !== "ADMIN" && session.role !== "SUPERADMIN") return NextResponse.json({ message: "Forbidden" }, { status: 403 });
  try {
    const { uid } = await context.params;
    const profile = await getCfProfile(uid);
    if (!profile) return NextResponse.json({ message: "C&F not found" }, { status: 404 });
    return NextResponse.json(profile, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return NextResponse.json({ message: error instanceof Error ? error.message : "Could not load C&F" }, { status: 500 });
  }
}

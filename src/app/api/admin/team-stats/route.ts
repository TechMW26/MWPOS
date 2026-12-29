import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { getTeamStats } from "@/lib/services/admin-insights-service";

// Admin dashboard cards + per ASM / C&F numbers (last 30 days).
export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  if (session.role !== "ADMIN" && session.role !== "SUPERADMIN") return NextResponse.json({ message: "Forbidden" }, { status: 403 });
  try {
    return NextResponse.json(await getTeamStats(), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return NextResponse.json({ message: error instanceof Error ? error.message : "Could not load team numbers" }, { status: 500 });
  }
}

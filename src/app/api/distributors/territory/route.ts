import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { addableDistricts } from "@/lib/services/distributor-approval-service";

// State + district pairs the ASM / C&F may add distributors in.
export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  if (session.role !== "ASM" && session.role !== "C_AND_F") return NextResponse.json({ districts: [] });
  return NextResponse.json({ districts: await addableDistricts(session) }, { headers: { "Cache-Control": "private, no-store" } });
}

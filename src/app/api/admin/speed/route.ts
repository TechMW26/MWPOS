import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { adminDb } from "@/lib/db/admin";

// Admin-only: how long the LIVE server takes for each step. Open /api/admin/speed in the browser.
const bootedAt = Date.now();
let calls = 0;

export const dynamic = "force-dynamic";

export async function GET() {
  const started = Date.now();
  calls += 1;
  const coldStart = calls === 1;
  const steps: Record<string, number> = {};
  const time = async <T,>(name: string, work: () => Promise<T>) => {
    const t = Date.now();
    const value = await work();
    steps[name] = Date.now() - t;
    return value;
  };

  const session = await time("login check", () => getSession());
  if (!session) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  if (session.role !== "ADMIN" && session.role !== "SUPERADMIN") return NextResponse.json({ message: "Forbidden" }, { status: 403 });

  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  await time("first database call (includes sign-in to Firebase)", () => adminDb.ref("salesRegions").get());
  await time("users: ASM", () => adminDb.ref("users").orderByChild("role").equalTo("ASM").once("value"));
  await time("stores: DISTRIBUTOR (734)", () => adminDb.ref("stores").orderByChild("type").equalTo("DISTRIBUTOR").once("value"));
  await time("orders: last 30 days", () => adminDb.ref("orders").orderByChild("createdAt").startAt(since).once("value"));
  await time("5 reads at once", () => Promise.all(["products", "productSkus", "priceRules", "salesRegions", "userStoreMemberships"].map((path) => adminDb.ref(path).get())));

  return NextResponse.json({
    totalMs: Date.now() - started,
    coldStart,
    serverRegion: process.env.VERCEL_REGION ?? "local",
    serverUpForSeconds: Math.round((Date.now() - bootedAt) / 1000),
    stepsMs: steps,
  }, { headers: { "Cache-Control": "no-store" } });
}

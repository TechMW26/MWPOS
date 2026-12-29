import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { listUsers } from "@/lib/services/user-service";
import { listStores } from "@/lib/services/store-service";
import { regionKeysOf } from "@/lib/services/region-service";
import { createSalesRegion, deleteSalesRegion, listSalesRegions, RegionError, updateSalesRegion } from "@/lib/services/sales-region-service";
import { districtTerritoryKey } from "@/lib/auth/authorization";

function canManage(role: string) {
  return role === "ADMIN" || role === "SUPERADMIN";
}

function fail(error: unknown) {
  if (error instanceof RegionError) return NextResponse.json({ message: error.message }, { status: error.status });
  return NextResponse.json({ message: error instanceof Error ? error.message : "Something went wrong" }, { status: 500 });
}

// GET: regions + who looks after each (ASM, C&F) + distributor count. Admin/Superadmin.
// GET ?lite=1: just the regions (for the Add ASM / C&F forms).
export async function GET(request: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  if (!canManage(session.role)) return NextResponse.json({ message: "Forbidden" }, { status: 403 });
  try {
    const regions = await listSalesRegions();
    if (new URL(request.url).searchParams.get("lite") === "1") return NextResponse.json({ regions });
    const [asms, cfs, stores] = await Promise.all([listUsers({ role: "ASM" }), listUsers({ role: "C_AND_F" }), listStores("DISTRIBUTOR")]);
    const live = (user: { isActive?: boolean; approvalStatus?: string | null }) => user.isActive !== false && user.approvalStatus !== "REJECTED";
    const holder = (people: typeof asms, keys: string[]) => people.filter(live).filter((person) => regionKeysOf(person).some((key) => keys.includes(key))).map((person) => ({ uid: person.uid, name: person.displayName || person.phone || "User" }));
    const asmCf = (keys: string[]) => {
      const cfIds = new Set(asms.filter(live).filter((asm) => regionKeysOf(asm).some((key) => keys.includes(key))).map((asm) => asm.cfId).filter(Boolean));
      return cfs.filter(live).filter((cf) => cfIds.has(cf.uid)).map((cf) => ({ uid: cf.uid, name: cf.displayName || cf.phone || "C&F" }));
    };
    const rows = regions.map((region) => {
      const ownCfs = holder(cfs, region.districtKeys);
      return {
        ...region,
        asms: holder(asms, region.districtKeys),
        cfs: ownCfs.length ? ownCfs : asmCf(region.districtKeys),
        distributorCount: stores.filter((store) => region.districtKeys.includes(districtTerritoryKey(store.districtId) ?? "")).length,
        hiddenCount: Object.keys(region.hiddenSkus ?? {}).length,
      };
    });
    return NextResponse.json({ regions: rows }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return fail(error);
  }
}

export async function POST(request: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  if (!canManage(session.role)) return NextResponse.json({ message: "Forbidden" }, { status: 403 });
  try {
    const body = await request.json().catch(() => null) as { name?: unknown; state?: unknown; districts?: unknown } | null;
    const region = await createSalesRegion({
      name: typeof body?.name === "string" ? body.name : "",
      state: typeof body?.state === "string" ? body.state : "",
      districts: Array.isArray(body?.districts) ? body.districts.filter((item): item is string => typeof item === "string") : [],
    });
    return NextResponse.json(region, { status: 201 });
  } catch (error) {
    return fail(error);
  }
}

export async function PATCH(request: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  if (!canManage(session.role)) return NextResponse.json({ message: "Forbidden" }, { status: 403 });
  try {
    const body = await request.json().catch(() => null) as { id?: unknown; name?: unknown; districts?: unknown; hiddenSkuIds?: unknown } | null;
    if (typeof body?.id !== "string" || !body.id) return NextResponse.json({ message: "Region id required" }, { status: 400 });
    const region = await updateSalesRegion(body.id, {
      name: typeof body.name === "string" ? body.name : undefined,
      districts: Array.isArray(body.districts) ? body.districts.filter((item): item is string => typeof item === "string") : undefined,
      hiddenSkuIds: Array.isArray(body.hiddenSkuIds) ? body.hiddenSkuIds.filter((item): item is string => typeof item === "string") : undefined,
    });
    return NextResponse.json(region);
  } catch (error) {
    return fail(error);
  }
}

export async function DELETE(request: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  if (!canManage(session.role)) return NextResponse.json({ message: "Forbidden" }, { status: 403 });
  try {
    const id = new URL(request.url).searchParams.get("id");
    if (!id) return NextResponse.json({ message: "Region id required" }, { status: 400 });
    await deleteSalesRegion(id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return fail(error);
  }
}

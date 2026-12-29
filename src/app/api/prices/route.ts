import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { adminDb } from "@/lib/db/admin";
import { getStore } from "@/lib/services/store-service";
import { listPriceRules, savePriceList } from "@/lib/services/price-service";
import { writeAuditLog } from "@/lib/services/audit-service";
import { normalizePlace, type PriceScope } from "@/lib/pricing/price-rules";

const SCOPES: PriceScope[] = ["STATE", "DISTRICT", "DISTRIBUTOR"];
const MAX_PRICE_PAISE = 100_000_000; // Rs 10 lakh per piece: anything above is a typo

function canManage(role: string) {
  return role === "ADMIN" || role === "SUPERADMIN";
}

// All price lists (Admin / Superadmin).
export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  if (!canManage(session.role)) return NextResponse.json({ message: "Forbidden" }, { status: 403 });
  try {
    return NextResponse.json({ rules: await listPriceRules() }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return NextResponse.json({ message: error instanceof Error ? error.message : "Could not load prices" }, { status: 500 });
  }
}

// Save one price list: { scope, state?, district?, storeId?, prices: [{ skuId, pricePaise | null }] }
export async function POST(request: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  if (!canManage(session.role)) return NextResponse.json({ message: "Forbidden" }, { status: 403 });
  try {
    const body = await request.json().catch(() => null) as { scope?: unknown; state?: unknown; district?: unknown; storeId?: unknown; prices?: unknown } | null;
    const scope = SCOPES.find((item) => item === body?.scope);
    if (!scope) return NextResponse.json({ message: "Choose State, District or Distributor" }, { status: 400 });

    let scopeKey = "";
    let label = "";
    if (scope === "DISTRIBUTOR") {
      const store = typeof body?.storeId === "string" ? await getStore(body.storeId) : null;
      if (!store || store.type !== "DISTRIBUTOR") return NextResponse.json({ message: "Distributor not found" }, { status: 404 });
      scopeKey = store.id;
      label = [store.code, store.name].filter(Boolean).join(" ");
    } else {
      const state = typeof body?.state === "string" ? body.state.trim() : "";
      const district = typeof body?.district === "string" ? body.district.trim() : "";
      if (!state) return NextResponse.json({ message: "Choose a state" }, { status: 400 });
      if (scope === "DISTRICT" && !district) return NextResponse.json({ message: "Choose a district" }, { status: 400 });
      scopeKey = scope === "STATE" ? normalizePlace(state) : `${normalizePlace(state)}|${normalizePlace(district)}`;
      label = scope === "STATE" ? state : `${district}, ${state}`;
    }

    if (!Array.isArray(body?.prices) || body.prices.length === 0) return NextResponse.json({ message: "No prices to save" }, { status: 400 });
    if (body.prices.length > 2000) return NextResponse.json({ message: "Too many prices at once" }, { status: 400 });
    const prices: Array<{ skuId: string; pricePaise: number | null }> = [];
    for (const raw of body.prices as Array<{ skuId?: unknown; pricePaise?: unknown }>) {
      const skuId = typeof raw?.skuId === "string" ? raw.skuId : "";
      if (!skuId) return NextResponse.json({ message: "A price row is missing its product" }, { status: 400 });
      if (raw.pricePaise === null) { prices.push({ skuId, pricePaise: null }); continue; }
      const pricePaise = Number(raw.pricePaise);
      if (!Number.isSafeInteger(pricePaise) || pricePaise <= 0 || pricePaise > MAX_PRICE_PAISE) {
        return NextResponse.json({ message: "Every price must be more than Rs 0" }, { status: 400 });
      }
      prices.push({ skuId, pricePaise });
    }
    const skuChecks = await Promise.all(prices.map((price) => adminDb.ref(`productSkus/${price.skuId}`).get()));
    if (skuChecks.some((snap) => !snap.exists())) return NextResponse.json({ message: "A product in this list no longer exists. Reload the page." }, { status: 400 });

    const result = await savePriceList({ scope, scopeKey, label, prices, actorUid: session.uid });
    await writeAuditLog({ actorId: session.uid, action: "PRODUCT_UPDATED", entityType: "PRICE_LIST", entityId: `${scope}:${scopeKey}`, before: null, after: { label, ...result } }).catch(() => undefined);
    return NextResponse.json({ ok: true, label, ...result });
  } catch (error) {
    return NextResponse.json({ message: error instanceof Error ? error.message : "Could not save prices" }, { status: 500 });
  }
}

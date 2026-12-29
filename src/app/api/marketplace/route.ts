import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { asmCoversStore } from "@/lib/auth/authorization";
import { adminDb } from "@/lib/db/admin";
import { listStores, listStoresByIds, listStoresForAsms } from "@/lib/services/store-service";
import { listPriceRules } from "@/lib/services/price-service";
import { rulesForStores, withStorePrices } from "@/lib/pricing/price-rules";
import { listSalesRegions } from "@/lib/services/sales-region-service";
import { regionForDistrictId } from "@/lib/regions/region-types";
import type { Product, ProductSku, SessionData, Store, User } from "@/types/models";

async function marketplaceStores(
  session: SessionData,
  storeType: "DISTRIBUTION" | "DISTRIBUTOR",
  mine: boolean
): Promise<Store[]> {
  if (session.role === "DISTRIBUTOR") {
    return listStoresByIds(
      session.distributorIds.length ? session.distributorIds : session.storeIds,
      storeType
    );
  }
  if (session.role === "ASM") {
    return listStoresForAsms([session], storeType);
  }
  if (session.role === "C_AND_F") {
    if (mine) return listStoresByIds(session.storeIds, storeType);
    const asmsSnap = await adminDb.ref("users").orderByChild("cfId").equalTo(session.uid).get();
    const asms = Object.values((asmsSnap.val() as Record<string, User> | null) ?? {})
      .filter((user) => user.role === "ASM" && user.isActive && user.approvalStatus === "APPROVED");
    return listStoresForAsms(asms, storeType);
  }
  return listStores(storeType);
}

export async function GET(request: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const storeType = searchParams.get("storeType") === "DISTRIBUTION" ? "DISTRIBUTION" : "DISTRIBUTOR";
  const mine = searchParams.get("mine") === "1";

  const [skuSnap, productSnap, stores, allRules, salesRegions] = await Promise.all([
    adminDb.ref("productSkus").once("value"),
    adminDb.ref("products").once("value"),
    marketplaceStores(session, storeType, mine),
    listPriceRules(),
    listSalesRegions(),
  ]);

  const visibleStores = stores.filter((store) => {
    if (!store.isActive || store.approvalStatus !== "APPROVED") return false;
    if (mine) return store.ownerUid === session.uid || session.storeIds.includes(store.id) || session.distributorIds.includes(store.id);
    if (session.role === "ASM") return asmCoversStore(session, store);
    return true;
  });

  const products = productSnap.exists() ? Object.values(productSnap.val() as Record<string, Product>) : [];
  const activeProducts = products.filter((product) => product.isActive !== false);
  const activeProductIds = new Set(activeProducts.map((product) => product.id));
  const skus = skuSnap.exists() ? Object.values(skuSnap.val() as Record<string, ProductSku>) : [];
  const activeSkus = skus.filter((sku) => sku.isActive !== false && activeProductIds.has(sku.productId));
  const productIdsWithSkus = new Set(activeSkus.map((sku) => sku.productId));

  // Regional prices: screens get the rules for these stores. A distributor with
  // one shop sees its own price directly in the SKU list.
  const priceRules = storeType === "DISTRIBUTOR" ? rulesForStores(allRules, visibleStores) : [];
  const ownStore = session.role === "DISTRIBUTOR" && visibleStores.length === 1 ? visibleStores[0] : null;
  // Products switched off for a region: hidden for that region's distributors.
  const regionHidden: Record<string, string[]> = {};
  if (storeType === "DISTRIBUTOR") {
    for (const store of visibleStores) {
      const hidden = Object.keys(regionForDistrictId(salesRegions, store.districtId)?.hiddenSkus ?? {});
      if (hidden.length) regionHidden[store.id] = hidden;
    }
  }
  const ownHidden = new Set(ownStore ? regionHidden[ownStore.id] ?? [] : []);
  const pricedSkus = (ownStore ? withStorePrices(activeSkus, ownStore, priceRules) : activeSkus).filter((sku) => !ownHidden.has(sku.id));

  return NextResponse.json({
    skus: pricedSkus,
    priceRules,
    regionHidden,
    products: activeProducts.filter((product) => productIdsWithSkus.has(product.id)),
    stores: visibleStores,
  }, {
    headers: { "Cache-Control": "private, max-age=30, stale-while-revalidate=120" },
  });
}

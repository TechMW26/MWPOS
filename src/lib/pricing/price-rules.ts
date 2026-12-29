import { districtTerritoryKey } from "@/lib/auth/authorization";

// Regional prices. A rule sets the per-piece selling price (paise, before tax)
// of one SKU for one place. The most specific rule wins:
//   DISTRIBUTOR (one shop)  >  DISTRICT  >  STATE  >  the SKU's normal price.
// Used by the server (order totals) and by screens (prices shown), so both agree.

export type PriceScope = "STATE" | "DISTRICT" | "DISTRIBUTOR";
export const PRICE_SCOPES: PriceScope[] = ["DISTRIBUTOR", "DISTRICT", "STATE"];

export type PriceRule = {
  id: string;
  skuId: string;
  scope: PriceScope;
  scopeKey: string; // state: "madhya pradesh" | district: "madhya pradesh|bhopal" | distributor: store id
  label: string; // readable: "Madhya Pradesh", "Bhopal, Madhya Pradesh", "MWD-0733 Krishna Dist."
  sellingPrice: number; // paise per piece, before tax
  updatedAt: string;
  updatedBy?: string | null;
};

type StoreLike = { id: string; state?: string | null; districtId?: string | null };

export function normalizePlace(value: unknown): string {
  return String(value ?? "").trim().replace(/\s+/g, " ").toLocaleLowerCase("en-IN");
}

export function stateKeyOf(store: Pick<StoreLike, "state" | "districtId">): string | null {
  const state = normalizePlace(store.state) || normalizePlace(String(store.districtId ?? "").split("|")[0]);
  return state || null;
}

export function priceKeysFor(store: StoreLike): Record<PriceScope, string | null> {
  return { DISTRIBUTOR: store.id || null, DISTRICT: districtTerritoryKey(store.districtId), STATE: stateKeyOf(store) };
}

// Firebase keys cannot hold . # $ [ ] /
export function priceRuleId(scope: PriceScope, scopeKey: string, skuId: string): string {
  const safe = (value: string) => value.replace(/[.#$[\]/\s|]+/g, "_");
  return `${scope}__${safe(scopeKey)}__${safe(skuId)}`;
}

export type ResolvedPrice = { pricePaise: number; scope: PriceScope | "BASE"; label: string | null };

export function resolvePrice(skuId: string, basePaise: number, store: StoreLike | null | undefined, rules: PriceRule[] | null | undefined): ResolvedPrice {
  if (store && rules?.length) {
    const keys = priceKeysFor(store);
    for (const scope of PRICE_SCOPES) {
      const key = keys[scope];
      if (!key) continue;
      const rule = rules.find((item) => item.skuId === skuId && item.scope === scope && item.scopeKey === key);
      if (rule && Number.isSafeInteger(rule.sellingPrice) && rule.sellingPrice > 0) {
        return { pricePaise: rule.sellingPrice, scope, label: rule.label || null };
      }
    }
  }
  return { pricePaise: basePaise, scope: "BASE", label: null };
}

// Rules that can matter for any of these stores (to send to a screen).
export function rulesForStores(rules: PriceRule[], stores: StoreLike[]): PriceRule[] {
  const wanted = new Set<string>();
  for (const store of stores) {
    const keys = priceKeysFor(store);
    for (const scope of PRICE_SCOPES) if (keys[scope]) wanted.add(`${scope}:${keys[scope]}`);
  }
  return rules.filter((rule) => wanted.has(`${rule.scope}:${rule.scopeKey}`));
}

// SKUs with the price that applies at this store (for screens).
export function withStorePrices<T extends { id: string; sellingPrice: number }>(skus: T[], store: StoreLike | null | undefined, rules: PriceRule[] | null | undefined): T[] {
  if (!store || !rules?.length) return skus;
  return skus.map((sku) => {
    const resolved = resolvePrice(sku.id, Math.round(Number(sku.sellingPrice) || 0), store, rules);
    return resolved.scope === "BASE" ? sku : { ...sku, sellingPrice: resolved.pricePaise };
  });
}

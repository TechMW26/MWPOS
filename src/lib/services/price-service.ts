import { adminDb } from "@/lib/db/admin";
import { priceRuleId, type PriceRule, type PriceScope } from "@/lib/pricing/price-rules";

export async function listPriceRules(): Promise<PriceRule[]> {
  const snap = await adminDb.ref("priceRules").get();
  const value = (snap.val() as Record<string, PriceRule> | null) ?? {};
  return Object.values(value).filter((rule) => rule && rule.skuId && rule.scope && rule.scopeKey && Number(rule.sellingPrice) > 0);
}

// Save one price list: a price per SKU for one place. null = remove that SKU's
// special price (it falls back to the next level).
export async function savePriceList(input: {
  scope: PriceScope;
  scopeKey: string;
  label: string;
  prices: Array<{ skuId: string; pricePaise: number | null }>;
  actorUid: string;
}) {
  const now = new Date().toISOString();
  const updates: Record<string, unknown> = {};
  let saved = 0;
  let removed = 0;
  for (const entry of input.prices) {
    const id = priceRuleId(input.scope, input.scopeKey, entry.skuId);
    if (entry.pricePaise === null) {
      updates[id] = null;
      removed += 1;
    } else {
      const rule: PriceRule = { id, skuId: entry.skuId, scope: input.scope, scopeKey: input.scopeKey, label: input.label, sellingPrice: entry.pricePaise, updatedAt: now, updatedBy: input.actorUid };
      updates[id] = rule;
      saved += 1;
    }
  }
  if (Object.keys(updates).length) await adminDb.ref("priceRules").update(updates);
  return { saved, removed };
}

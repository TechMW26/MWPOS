import { normalizePlace } from "@/lib/pricing/price-rules";

// A region = a named group of districts inside one state (State -> Region -> District).
// One region has one ASM and one C&F. Products can be switched off per region.
export type SalesRegion = {
  id: string;
  name: string;
  state: string;
  districts: string[]; // readable names, e.g. ["Bhopal", "Sehore"]
  districtKeys: string[]; // "madhya pradesh|bhopal" (same key as territory matching)
  hiddenSkus?: Record<string, true> | null; // products NOT sold in this region
  createdAt: string;
  updatedAt: string;
};

export function districtKey(state: string, district: string): string {
  return `${normalizePlace(state)}|${normalizePlace(district)}`;
}

// The region a store / district id ("State|District|...") belongs to.
export function regionForDistrictId(regions: SalesRegion[], districtId: string | null | undefined): SalesRegion | null {
  if (!districtId) return null;
  const [state, district] = districtId.split("|");
  if (!state || !district) return null;
  const key = districtKey(state, district);
  return regions.find((region) => region.districtKeys?.includes(key)) ?? null;
}

// Territory rows for an ASM / C&F who looks after these regions.
export function locationsForRegions(regions: SalesRegion[]) {
  return regions.flatMap((region) => region.districts.map((district) => ({ state: region.state, district, ward: "", districtId: `${region.state}|${district}` })));
}

export function isSkuSoldInRegion(region: SalesRegion | null | undefined, skuId: string): boolean {
  return !region?.hiddenSkus?.[skuId];
}

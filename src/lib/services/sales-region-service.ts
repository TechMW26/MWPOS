import { v4 as uuidv4 } from "uuid";
import { adminDb } from "@/lib/db/admin";
import { districtKey, type SalesRegion } from "@/lib/regions/region-types";

export async function listSalesRegions(): Promise<SalesRegion[]> {
  const snap = await adminDb.ref("salesRegions").get();
  const value = (snap.val() as Record<string, SalesRegion> | null) ?? {};
  return Object.values(value)
    .filter((region) => region && region.id && region.name)
    .map((region) => ({ ...region, districts: region.districts ?? [], districtKeys: region.districtKeys ?? [] }))
    .sort((a, b) => a.state.localeCompare(b.state) || a.name.localeCompare(b.name));
}

export class RegionError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

// Checks a region's districts: same state, at least one, none already in another region.
async function cleanDistricts(state: string, districts: string[], exceptId: string | null) {
  const names = Array.from(new Set(districts.map((name) => name.trim()).filter(Boolean)));
  if (!names.length) throw new RegionError("Choose at least one district");
  const keys = names.map((name) => districtKey(state, name));
  const others = (await listSalesRegions()).filter((region) => region.id !== exceptId);
  for (const [index, key] of keys.entries()) {
    const owner = others.find((region) => region.districtKeys.includes(key));
    if (owner) throw new RegionError(`${names[index]} is already in region "${owner.name}"`);
  }
  return { names, keys };
}

export async function createSalesRegion(input: { name: string; state: string; districts: string[] }): Promise<SalesRegion> {
  const name = input.name.trim();
  const state = input.state.trim();
  if (name.length < 2) throw new RegionError("Region name is too short");
  if (!state) throw new RegionError("Choose a state");
  const existing = await listSalesRegions();
  if (existing.some((region) => region.name.toLowerCase() === name.toLowerCase())) throw new RegionError("A region with this name already exists");
  const { names, keys } = await cleanDistricts(state, input.districts, null);
  const now = new Date().toISOString();
  const region: SalesRegion = { id: uuidv4(), name, state, districts: names, districtKeys: keys, hiddenSkus: null, createdAt: now, updatedAt: now };
  await adminDb.ref(`salesRegions/${region.id}`).set(region);
  return region;
}

export async function updateSalesRegion(id: string, input: { name?: string; districts?: string[]; hiddenSkuIds?: string[] }): Promise<SalesRegion> {
  const snap = await adminDb.ref(`salesRegions/${id}`).get();
  const region = snap.val() as SalesRegion | null;
  if (!region) throw new RegionError("Region not found", 404);
  const updates: Partial<SalesRegion> = { updatedAt: new Date().toISOString() };
  if (input.name !== undefined) {
    const name = input.name.trim();
    if (name.length < 2) throw new RegionError("Region name is too short");
    const existing = await listSalesRegions();
    if (existing.some((item) => item.id !== id && item.name.toLowerCase() === name.toLowerCase())) throw new RegionError("A region with this name already exists");
    updates.name = name;
  }
  if (input.districts !== undefined) {
    const { names, keys } = await cleanDistricts(region.state, input.districts, id);
    updates.districts = names;
    updates.districtKeys = keys;
  }
  if (input.hiddenSkuIds !== undefined) {
    const ids = Array.from(new Set(input.hiddenSkuIds.filter((skuId) => typeof skuId === "string" && skuId && !/[.#$[\]/]/.test(skuId))));
    updates.hiddenSkus = ids.length ? Object.fromEntries(ids.map((skuId) => [skuId, true as const])) : null;
  }
  await adminDb.ref(`salesRegions/${id}`).update(updates);
  return { ...region, ...updates } as SalesRegion;
}

export async function deleteSalesRegion(id: string) {
  await adminDb.ref(`salesRegions/${id}`).set(null);
}

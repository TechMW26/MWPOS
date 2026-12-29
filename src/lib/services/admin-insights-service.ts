import { adminDb } from "@/lib/db/admin";
import { listUsers } from "@/lib/services/user-service";
import { listStores } from "@/lib/services/store-service";
import { asmCoversStore } from "@/lib/auth/authorization";
import { regionKeysOf } from "@/lib/services/region-service";
import { listSalesRegions } from "@/lib/services/sales-region-service";
import { onboardingProblem } from "@/lib/distributor-onboarding";
import { stageOf, type InsightStage } from "@/lib/services/distributor-insights";
import { paymentInfo, paymentTotals } from "@/lib/orders/payment-labels";
import type { Order, Store, User } from "@/types/models";

const DAY = 24 * 60 * 60 * 1000;
const live = (user: User) => user.isActive !== false && user.approvalStatus !== "REJECTED";
const notCancelled = (order: Order) => stageOf(order.status) !== "CANCELLED";

function records(value: unknown): Order[] {
  return Object.values((value as Record<string, Order> | null) ?? {}).filter((order) => order && order.id);
}

async function recentOrders(days: number): Promise<Order[]> {
  const cutoff = new Date(Date.now() - days * DAY).toISOString();
  return records((await adminDb.ref("orders").orderByChild("createdAt").startAt(cutoff).get()).val());
}

export type PersonStats = { distributors: number; orders30: number; value30: number; pending: number; lastOrderAt: string | null };
export type CfStats = PersonStats & { asms: number; waiting: number };

// Counts for the Admin dashboard cards + per ASM / C&F numbers for the lists.
export async function getTeamStats() {
  const [asms, cfs, stores, orders] = await Promise.all([listUsers({ role: "ASM" }), listUsers({ role: "C_AND_F" }), listStores("DISTRIBUTOR"), recentOrders(30)]);
  const activeStores = stores.filter((store) => store.isActive !== false);
  const liveAsms = asms.filter(live);

  const storesOfAsm = new Map<string, Store[]>();
  for (const asm of liveAsms) storesOfAsm.set(asm.uid, activeStores.filter((store) => asmCoversStore(asm, store)));

  const asmStats: Record<string, PersonStats> = {};
  for (const asm of asms) {
    const mine = orders.filter((order) => order.asmId === asm.uid || order.placedByUid === asm.uid);
    const counted = mine.filter(notCancelled);
    asmStats[asm.uid] = {
      distributors: storesOfAsm.get(asm.uid)?.length ?? 0,
      orders30: counted.length,
      value30: counted.reduce((sum, order) => sum + (Number(order.totalPaise) || 0), 0),
      pending: mine.filter((order) => ["APPROVAL", "CF"].includes(stageOf(order.status))).length,
      lastOrderAt: mine.map((order) => order.createdAt).sort().at(-1) ?? null,
    };
  }

  const cfStats: Record<string, CfStats> = {};
  for (const cf of cfs) {
    const cfAsms = liveAsms.filter((asm) => asm.cfId === cf.uid);
    const storeIds = new Set(cfAsms.flatMap((asm) => (storesOfAsm.get(asm.uid) ?? []).map((store) => store.id)));
    const mine = orders.filter((order) => order.cfId === cf.uid);
    const counted = mine.filter(notCancelled);
    cfStats[cf.uid] = {
      asms: cfAsms.length,
      distributors: storeIds.size,
      orders30: counted.length,
      value30: counted.reduce((sum, order) => sum + (Number(order.totalPaise) || 0), 0),
      pending: mine.filter((order) => stageOf(order.status) === "CF").length,
      waiting: mine.filter((order) => stageOf(order.status) === "CF").length,
      lastOrderAt: mine.map((order) => order.createdAt).sort().at(-1) ?? null,
    };
  }

  return {
    counts: {
      asms: { total: asms.filter((asm) => asm.isActive !== false).length, approved: asms.filter((asm) => asm.isActive !== false && asm.approvalStatus === "APPROVED").length, pending: asms.filter((asm) => asm.isActive !== false && asm.approvalStatus === "PENDING").length },
      cfs: { total: cfs.filter((cf) => cf.isActive !== false).length, withAsms: cfs.filter((cf) => (cfStats[cf.uid]?.asms ?? 0) > 0).length },
      distributors: {
        total: activeStores.length,
        pendingApproval: activeStores.filter((store) => store.approvalStatus === "PENDING").length,
        checklistPending: activeStores.filter((store) => !store.onboarding || onboardingProblem(store.onboarding) !== null).length,
      },
      orders30: orders.filter(notCancelled).length,
    },
    asmStats,
    cfStats,
  };
}

export type CfOrderRow = {
  id: string; createdAt: string; status: string; stage: InsightStage; totalPaise: number;
  distributorId: string; distributorName: string; distributorCode: string | null; asmName: string | null;
  paymentLabel: string; paymentTone: string; paymentMode: string | null; pauseReason: string | null;
};

// Everything about one C&F: their ASMs, regions, orders and payment picture.
export async function getCfProfile(uid: string) {
  const cf = (await adminDb.ref(`users/${uid}`).get()).val() as User | null;
  if (!cf || cf.role !== "C_AND_F") return null;
  const [asms, stores, regions, orderSnap] = await Promise.all([
    listUsers({ role: "ASM" }), listStores("DISTRIBUTOR"), listSalesRegions(),
    adminDb.ref("orders").orderByChild("cfId").equalTo(uid).get(),
  ]);
  const cfAsms = asms.filter(live).filter((asm) => asm.cfId === uid);
  const activeStores = stores.filter((store) => store.isActive !== false);
  const regionKeys = new Set([...regionKeysOf(cf), ...cfAsms.flatMap(regionKeysOf)]);
  const cfRegions = regions.filter((region) => region.districtKeys.some((key) => regionKeys.has(key)));
  const storeById = new Map(stores.map((store) => [store.id, store]));
  const userById = new Map(asms.map((asm) => [asm.uid, asm]));

  const orders = records(orderSnap.val()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const rows: CfOrderRow[] = orders.slice(0, 300).map((order) => {
    const store = storeById.get(order.distributorId);
    const payment = paymentInfo(order);
    const asm = order.asmId ? userById.get(order.asmId) : null;
    return {
      id: order.id, createdAt: order.createdAt, status: order.status, stage: stageOf(order.status), totalPaise: Number(order.totalPaise) || 0,
      distributorId: order.distributorId, distributorName: store?.name ?? "Distributor", distributorCode: store?.code ?? null,
      asmName: asm?.displayName ?? null, paymentLabel: payment.label, paymentTone: payment.tone, paymentMode: order.paymentMode ?? null,
      pauseReason: order.pausedAt ? order.pauseReason ?? "Paused" : null,
    };
  });

  const counted = orders.filter(notCancelled);
  const stageCounts: Record<InsightStage, number> = { APPROVAL: 0, CF: 0, PACKING: 0, DISPATCHED: 0, DELIVERED: 0, CANCELLED: 0 };
  for (const order of orders) stageCounts[stageOf(order.status)] += 1;
  const monthStart = new Date(); monthStart.setDate(1); monthStart.setHours(0, 0, 0, 0);
  const thisMonth = counted.filter((order) => Date.parse(order.createdAt) >= monthStart.getTime());

  return {
    cf: { uid: cf.uid, name: cf.displayName || cf.phone || "C&F", phone: cf.phone, altPhone: cf.altPhone ?? null, isActive: cf.isActive !== false, createdAt: cf.createdAt },
    regions: cfRegions.map((region) => ({ id: region.id, name: region.name, state: region.state, districts: region.districts })),
    asms: cfAsms.map((asm) => ({
      uid: asm.uid, name: asm.displayName || asm.phone || "ASM", phone: asm.phone, approvalStatus: asm.approvalStatus,
      distributors: activeStores.filter((store) => asmCoversStore(asm, store)).length,
    })),
    summary: {
      totalOrders: orders.length,
      totalPaise: counted.reduce((sum, order) => sum + (Number(order.totalPaise) || 0), 0),
      thisMonthOrders: thisMonth.length,
      thisMonthPaise: thisMonth.reduce((sum, order) => sum + (Number(order.totalPaise) || 0), 0),
      waiting: stageCounts.CF,
      stageCounts,
      ...paymentTotals(orders),
      lastOrderAt: orders[0]?.createdAt ?? null,
    },
    orders: rows,
    truncated: orders.length > rows.length,
  };
}

import { adminDb } from "@/lib/db/admin";
import { getPiecesPerBox } from "@/lib/cart/order-cart";
import type { Order, OrderItem, ProductSku, Store, User } from "@/types/models";
import { paymentInfo, paymentTotals, type PaymentTone } from "@/lib/orders/payment-labels";

// Everything an ASM needs to know about one distributor's orders, on one screen.

export type InsightStage = "APPROVAL" | "CF" | "PACKING" | "DISPATCHED" | "DELIVERED" | "CANCELLED";

export function stageOf(status: string): InsightStage {
  if (status === "DELIVERED") return "DELIVERED";
  if (status === "SHIPPED") return "DISPATCHED";
  if (["CF_APPROVED", "ALLOCATED", "PICKING", "PACKED"].includes(status)) return "PACKING";
  if (["PENDING_CF_APPROVAL", "OTP_VERIFIED"].includes(status)) return "CF";
  if (["CANCELLED", "REJECTED", "CF_REJECTED"].includes(status)) return "CANCELLED";
  return "APPROVAL";
}

export function splitBoxes(pieces: number, piecesPerBox: number) {
  const perBox = getPiecesPerBox(piecesPerBox);
  const safe = Math.max(0, Math.floor(Number(pieces) || 0));
  return { boxes: Math.floor(safe / perBox), loose: safe % perBox, pieces: safe, perBox };
}

export type InsightOrder = {
  id: string;
  status: string;
  stage: InsightStage;
  createdAt: string;
  totalPaise: number;
  paymentMode: string | null;
  payment: { label: string; tone: PaymentTone };
  pauseReason: string | null;
  source: { role: string | null; name: string | null };
  boxes: number;
  loose: number;
  pieces: number;
  items: Array<{ name: string; sku: string; boxes: number; loose: number; pieces: number; totalPaise: number }>;
  times: { approvedAt: string | null; forwardedAt: string | null; packedAt: string | null; shippedAt: string | null; deliveredAt: string | null; cancelledAt: string | null };
};

export type DistributorInsights = {
  store: { id: string; name: string; code: string | null; city: string; state: string; phone: string; address: string };
  khataDuePaise: number;
  summary: {
    totalOrders: number;
    activeOrders: number;
    totalPaise: number;
    totalBoxes: number;
    thisMonthPaise: number;
    thisMonthOrders: number;
    lastOrderAt: string | null;
    paidPaise: number;
    creditPaise: number;
    pendingPaise: number;
    stageCounts: Record<InsightStage, number>;
  };
  orders: InsightOrder[];
  truncated: boolean;
};

const MAX_ORDERS = 150;

function firstTime(order: Order, statuses: string[]): string | null {
  const changes = Object.values(order.statusHistory ?? {}).filter((change) => change && statuses.includes(change.to));
  if (!changes.length) return null;
  return changes.map((change) => change.changedAt).sort()[0] ?? null;
}

// Piece-count per SKU, read once per SKU (shared with the notification code).
export async function loadPiecesPerBox(skuIds: Iterable<string>): Promise<Map<string, number>> {
  const ids = Array.from(new Set(Array.from(skuIds).filter(Boolean)));
  const skus = await Promise.all(ids.map(async (id) => {
    try { return (await adminDb.ref(`productSkus/${id}`).get()).val() as ProductSku | null; } catch { return null; }
  }));
  return new Map(ids.map((id, index) => [id, getPiecesPerBox(skus[index]?.piecesPerBox)]));
}

// onlyForAsmUid: an ASM sees its own orders and the distributor's self orders,
// never orders another ASM placed. Admin/Superadmin pass nothing and see all.
export async function getDistributorInsights(store: Store, onlyForAsmUid?: string | null): Promise<DistributorInsights> {
  const [indexSnap, khataSnap] = await Promise.all([
    adminDb.ref(`ordersByDistributor/${store.id}`).get(),
    adminDb.ref(`khataBalances/${store.id}`).get(),
  ]);
  const index = (indexSnap.val() as Record<string, { orderId?: string; createdAt?: string }> | null) ?? {};
  const orderIds = Object.entries(index)
    .sort((a, b) => String(b[1]?.createdAt ?? "").localeCompare(String(a[1]?.createdAt ?? "")))
    .map(([id, entry]) => entry?.orderId || id);
  const truncated = orderIds.length > MAX_ORDERS;

  const orders = (await Promise.all(orderIds.slice(0, MAX_ORDERS).map(async (id) => {
    try { return (await adminDb.ref(`orders/${id}`).get()).val() as Order | null; } catch { return null; }
  }))).filter((order): order is Order => Boolean(order && order.id && order.distributorId === store.id));

  const itemsOf = (order: Order) => Object.values(((order as { items?: Record<string, OrderItem> }).items) ?? {}).filter(Boolean);
  const perBox = await loadPiecesPerBox(orders.flatMap((order) => itemsOf(order).map((item) => item.skuId)));

  const placerIds = Array.from(new Set(orders.map((order) => order.placedByUid).filter((id): id is string => Boolean(id))));
  const placers = await Promise.all(placerIds.map(async (id) => {
    try { return (await adminDb.ref(`users/${id}`).get()).val() as User | null; } catch { return null; }
  }));
  const placerById = new Map(placerIds.map((id, i) => [id, placers[i]]));

  const visibleOrders = onlyForAsmUid
    ? orders.filter((order) => {
      if (order.asmId === onlyForAsmUid || order.placedByUid === onlyForAsmUid) return true;
      const placer = order.placedByUid ? placerById.get(order.placedByUid) : null;
      return placer?.role !== "ASM" && !order.asmId;
    })
    : orders;

  const insightOrders: InsightOrder[] = visibleOrders.map((order) => {
    const items = itemsOf(order).map((item) => {
      const split = splitBoxes(item.quantity, perBox.get(item.skuId) ?? 1);
      return { name: item.productName, sku: item.sku, boxes: split.boxes, loose: split.loose, pieces: split.pieces, totalPaise: Number(item.totalPaise) || 0 };
    });
    const placer = order.placedByUid ? placerById.get(order.placedByUid) : null;
    return {
      id: order.id,
      status: order.status,
      stage: stageOf(order.status),
      createdAt: order.createdAt,
      totalPaise: Number(order.totalPaise) || 0,
      paymentMode: order.paymentMode ?? null,
      payment: paymentInfo(order),
      pauseReason: order.pausedAt ? order.pauseReason || "Paused" : null,
      source: { role: placer?.role ?? null, name: placer?.displayName ?? null },
      boxes: items.reduce((sum, item) => sum + item.boxes, 0),
      loose: items.reduce((sum, item) => sum + item.loose, 0),
      pieces: items.reduce((sum, item) => sum + item.pieces, 0),
      items,
      times: {
        approvedAt: firstTime(order, ["PENDING_CF_APPROVAL", "OTP_VERIFIED"]),
        forwardedAt: firstTime(order, ["CF_APPROVED", "ALLOCATED"]),
        packedAt: firstTime(order, ["PACKED"]),
        shippedAt: firstTime(order, ["SHIPPED"]),
        deliveredAt: firstTime(order, ["DELIVERED"]),
        cancelledAt: firstTime(order, ["CANCELLED", "REJECTED", "CF_REJECTED"]),
      },
    };
  }).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

  const stageCounts: Record<InsightStage, number> = { APPROVAL: 0, CF: 0, PACKING: 0, DISPATCHED: 0, DELIVERED: 0, CANCELLED: 0 };
  for (const order of insightOrders) stageCounts[order.stage] += 1;
  const live = insightOrders.filter((order) => order.stage !== "CANCELLED");
  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);
  const thisMonth = live.filter((order) => Date.parse(order.createdAt) >= monthStart.getTime());
  const khata = khataSnap.val() as { balancePaise?: unknown } | null;

  return {
    store: { id: store.id, name: store.name, code: store.code ?? null, city: store.city ?? "", state: store.state ?? "", phone: store.phone ?? "", address: store.address ?? "" },
    khataDuePaise: Math.max(0, Number(khata?.balancePaise) || 0),
    summary: {
      totalOrders: insightOrders.length,
      activeOrders: live.filter((order) => order.stage !== "DELIVERED").length,
      totalPaise: live.reduce((sum, order) => sum + order.totalPaise, 0),
      totalBoxes: live.reduce((sum, order) => sum + order.boxes, 0),
      thisMonthPaise: thisMonth.reduce((sum, order) => sum + order.totalPaise, 0),
      thisMonthOrders: thisMonth.length,
      lastOrderAt: insightOrders[0]?.createdAt ?? null,
      ...paymentTotals(visibleOrders),
      stageCounts,
    },
    orders: insightOrders,
    truncated,
  };
}

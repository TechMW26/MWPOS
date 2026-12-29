// ============================================================
// Order Service — B2B Order lifecycle management
// ============================================================

import { listPriceRules } from "@/lib/services/price-service";
import { resolvePrice } from "@/lib/pricing/price-rules";
import { listSalesRegions } from "@/lib/services/sales-region-service";
import { regionForDistrictId } from "@/lib/regions/region-types";
import { adminDb } from "@/lib/db/admin";
import { v4 as uuidv4 } from "uuid";
import { reserveInventory, releaseInventoryReservation, fulfillFromReserved, receiveInventory } from "./inventory-service";
import type { KhataLedgerEntry, Order, OrderItem, OrderStatusChange, Distributor, Store, User } from "@/types/models";
import type { OrderPaymentMode, OrderPaymentProofType, OrderStatus } from "@/types";
import type { SessionData } from "@/types/models";
import { writeAuditLog } from "./audit-service";
import { sendOrderApprovalNotification } from "@/lib/notifications/order-notification";
import { notifyAsmsOfSelfOrder, notifyOrderParticipants } from "@/lib/notifications/order-events";
import { asmCoversStore } from "@/lib/auth/authorization";
import { validateOrderTransition } from "@/lib/orders/workflow";

interface CreateOrderInput {
  distributorId: string;
  sourceStoreId: string | null; // distribution store when inventory tracking is configured
  asmId: string;
  assignedCfId?: string | null;
  items: Array<{ skuId: string; productId: string; quantity: number }>;
  paymentMode?: OrderPaymentMode;
  paymentProofType?: OrderPaymentProofType | null;
  paymentProofUrl?: string | null;
  paymentProofFileName?: string | null;
  paymentProofMimeType?: string | null;
  paymentReference?: string | null;
  notes?: string | null;
  idempotencyKey: string;
}

interface OrderResult {
  orderId: string;
  status: OrderStatus;
  notificationDelivery?: { sent: boolean; devices: number };
}

const IDEMPOTENCY_WAIT_ATTEMPTS = 20;
const IDEMPOTENCY_WAIT_MS = 50;

async function waitForIdempotentOrder(orderId: string): Promise<Order | null> {
  for (let attempt = 0; attempt < IDEMPOTENCY_WAIT_ATTEMPTS; attempt += 1) {
    const order = await getOrder(orderId);
    if (order) return order;
    await new Promise((resolve) => setTimeout(resolve, IDEMPOTENCY_WAIT_MS));
  }
  return null;
}

// ─── Get product/SKU prices from server (never trust client) ─

type SkuPricing = {
  productId: string;
  productName: string;
  sku: string;
  sellingPrice: number;
  taxRate: number;
  taxType: string;
};

function finiteNumber(value: unknown, fallback: number | null = null): number | null {
  const parsed = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(parsed) ? parsed : fallback;
}

function buildSkuPricing(skuId: string, sku: any, product: any): SkuPricing {
  if (sku?.isActive === false) throw new Error(`SKU ${sku.sku || skuId} is inactive`);
  if (product?.isActive === false) throw new Error(`Product ${product.name || sku.productId || skuId} is inactive`);
  const productId = typeof sku.productId === "string" && sku.productId ? sku.productId : null;
  if (!productId) throw new Error(`SKU ${skuId} is missing a product link`);

  const sellingPrice = finiteNumber(sku.sellingPrice);
  if (!sellingPrice || sellingPrice <= 0) throw new Error(`SKU ${sku.sku || skuId} has an invalid selling price`);

  const taxRate = Math.min(100, Math.max(0, finiteNumber(sku.taxRate, 0) ?? 0));

  return {
    productId,
    productName: product?.name ?? sku.sku ?? "Unknown",
    sku: sku.sku ?? skuId,
    sellingPrice: Math.round(sellingPrice),
    taxRate,
    taxType: sku.taxType ?? "NONE",
  };
}

async function getSkuPricing(skuId: string): Promise<SkuPricing | null> {
  const skuSnap = await adminDb.ref(`productSkus/${skuId}`).get();
  if (!skuSnap.exists()) return null;
  const sku = skuSnap.val();
  const productSnap = await adminDb.ref(`products/${sku.productId}`).get();
  return buildSkuPricing(skuId, sku, productSnap.exists() ? productSnap.val() : null);
}

async function getSkuPricingMap(skuIds: string[]): Promise<Map<string, SkuPricing>> {
  const uniqueSkuIds = Array.from(new Set(skuIds));
  const skuEntries = await Promise.all(uniqueSkuIds.map(async (skuId) => {
    const skuSnap = await adminDb.ref(`productSkus/${skuId}`).get();
    return skuSnap.exists() ? [skuId, skuSnap.val()] as const : null;
  }));
  const skus = skuEntries.filter((entry): entry is readonly [string, any] => Boolean(entry));
  const productIds = Array.from(new Set(skus.map(([, sku]) => sku.productId).filter(Boolean)));
  const productEntries = await Promise.all(productIds.map(async (productId) => {
    const productSnap = await adminDb.ref(`products/${productId}`).get();
    return [productId, productSnap.exists() ? productSnap.val() : null] as const;
  }));
  const productsById = new Map(productEntries);
  const pricingBySkuId = new Map<string, SkuPricing>();

  for (const [skuId, sku] of skus) {
    pricingBySkuId.set(skuId, buildSkuPricing(skuId, sku, productsById.get(sku.productId)));
  }

  return pricingBySkuId;
}

// Regional price (this distributor > its district > its state) replaces the
// SKU's normal price. Same rule the screens use, so the bill matches the screen.
async function applyRegionalPrices(pricingBySkuId: Map<string, SkuPricing>, storeId: string) {
  const [storeSnap, rules] = await Promise.all([adminDb.ref(`stores/${storeId}`).get(), listPriceRules()]);
  if (!rules.length) return;
  const store = storeSnap.val() as { state?: string | null; districtId?: string | null } | null;
  if (!store) return;
  for (const [skuId, pricing] of pricingBySkuId) {
    const resolved = resolvePrice(skuId, pricing.sellingPrice, { id: storeId, state: store.state, districtId: store.districtId }, rules);
    if (resolved.scope !== "BASE") pricingBySkuId.set(skuId, { ...pricing, sellingPrice: resolved.pricePaise });
  }
}

// Products switched off for the distributor's region cannot be ordered there.
async function assertSoldInRegion(pricingBySkuId: Map<string, SkuPricing>, storeId: string) {
  const [storeSnap, regions] = await Promise.all([adminDb.ref(`stores/${storeId}`).get(), listSalesRegions()]);
  if (!regions.length) return;
  const store = storeSnap.val() as { districtId?: string | null } | null;
  const region = regionForDistrictId(regions, store?.districtId);
  if (!region?.hiddenSkus) return;
  for (const [skuId, pricing] of pricingBySkuId) {
    if (region.hiddenSkus[skuId]) throw new Error(`${pricing.productName} (${pricing.sku}) is not sold in ${region.name}. Remove it from the order.`);
  }
}

async function getCfIdForDistributor(distributor: Distributor): Promise<string | null> {
  // A directly assigned ASM decides the C&F.
  const assignedAsmId = (distributor as Distributor & { asmId?: string | null }).asmId;
  if (assignedAsmId) {
    const assigned = (await adminDb.ref(`users/${assignedAsmId}`).get()).val() as User | null;
    if (assigned?.cfId) return assigned.cfId;
  }
  if (!distributor.districtId) return null;
  const snap = await adminDb.ref("users").orderByChild("role").equalTo("ASM").once("value");
  if (!snap.exists()) return null;
  const users = Object.values(snap.val() as Record<string, User>);
  const matchingCfIds = Array.from(new Set(users
    .filter((user) => user.isActive && user.approvalStatus === "APPROVED" && asmCoversStore(user, distributor))
    .map((user) => user.cfId)
    .filter((cfId): cfId is string => Boolean(cfId))));
  if (matchingCfIds.length > 1) throw new Error("Multiple C&F accounts match this distributor territory; assign one explicitly");
  return matchingCfIds[0] ?? null;
}

async function resolveOrderSourceStore(order: Order): Promise<string | null> {
  if (order.sourceStoreId) {
    const current = await adminDb.ref(`stores/${order.sourceStoreId}`).get();
    if (current.exists()) {
      const store = current.val();
      if (store.isActive && store.approvalStatus === "APPROVED" && store.type === "DISTRIBUTION") {
        return order.sourceStoreId;
      }
    }
  }

  const snapshots = order.cfId
    ? await Promise.all([
        adminDb.ref("stores").orderByChild("ownerUid").equalTo(order.cfId).get(),
        adminDb.ref("stores").orderByChild("managerUid").equalTo(order.cfId).get(),
      ])
    : [await adminDb.ref("stores").orderByChild("type").equalTo("DISTRIBUTION").get()];
  const stores = new Map<string, Store>();
  for (const snapshot of snapshots) {
    const records = (snapshot.val() as Record<string, Store> | null) ?? {};
    for (const store of Object.values(records)) {
      if (store.type === "DISTRIBUTION" && store.isActive && store.approvalStatus === "APPROVED") {
        stores.set(store.id, store);
      }
    }
  }
  const candidates = Array.from(stores.values());
  const matched = order.cfId ? candidates[0] : candidates.length === 1 ? candidates[0] : null;
  if (!matched) return null;

  await adminDb.ref(`orders/${order.id}`).update({ sourceStoreId: matched.id, updatedAt: new Date().toISOString() });
  return matched.id;
}

// ─── Create Order (ASM places for a Distributor) ─────────────

export async function createOrder(input: CreateOrderInput, session: SessionData): Promise<OrderResult> {
  // Check idempotency
  const idemSnap = await adminDb.ref(`idempotencyKeys/order/${input.idempotencyKey}`).get();
  if (idemSnap.exists()) {
    const existingOrderId = String(idemSnap.val().orderId || "");
    const existingOrder = existingOrderId ? await waitForIdempotentOrder(existingOrderId) : null;
    if (existingOrder) return { orderId: existingOrder.id, status: existingOrder.status };
    throw new Error("This order request is already being processed. Please wait a moment and refresh.");
  }

  // Verify distributor exists and caller can order for it
  const distSnap = await adminDb.ref(`stores/${input.distributorId}`).get();
  if (!distSnap.exists()) throw new Error("Distributor not found");
  const distributor = distSnap.val() as Distributor;

  if (!distributor.isActive || distributor.approvalStatus !== "APPROVED") {
    throw new Error("Distributor is not active and approved for ordering");
  }

  if (session.role === "ASM" && !asmCoversStore(session, distributor)) {
    throw new Error("This distributor is not assigned to you");
  }
  if (session.role === "DISTRIBUTOR" && !session.distributorIds.includes(input.distributorId) && !session.storeIds.includes(input.distributorId)) {
    throw new Error("Distributor is not linked to your account");
  }
  if (session.role === "C_AND_F") {
    const asmsSnap = await adminDb.ref("users").orderByChild("role").equalTo("ASM").get();
    const asms = Object.values((asmsSnap.val() as Record<string, User> | null) || {});
    const assignedAsms = asms.filter((asm) => asm.cfId === session.uid && asm.isActive && asm.approvalStatus === "APPROVED");
    if (!assignedAsms.some((asm) => asmCoversStore(asm, distributor))) {
      throw new Error("Distributor is not assigned to your C&F account");
    }
  }

  const placedByDistributor = session.role === "DISTRIBUTOR";
  const placedByCf = session.role === "C_AND_F";

  // Get C&F assignment
  let cfId: string | null = input.assignedCfId ?? null;
  if (session.role === "ASM") {
    cfId = session.cfId ?? cfId;
  } else if (placedByCf) {
    cfId = session.uid;
  } else if (placedByDistributor) {
    cfId = session.cfId ?? cfId ?? await getCfIdForDistributor(distributor);
  }

  const orderId = uuidv4();
  const now = new Date().toISOString();
  const initialStatusHistoryId = uuidv4();

  // Build order items with server-verified pricing
  const orderItems: Record<string, OrderItem> = {};
  let subtotalPaise = 0;
  let taxPaise = 0;
  const pricingBySkuId = await getSkuPricingMap(input.items.map((item) => item.skuId));
  await applyRegionalPrices(pricingBySkuId, input.distributorId);
  await assertSoldInRegion(pricingBySkuId, input.distributorId);

  for (const item of input.items) {
    const pricing = pricingBySkuId.get(item.skuId);
    if (!pricing) throw new Error(`SKU ${item.skuId} not found`);

    const lineTotal = pricing.sellingPrice * item.quantity;
    if (!Number.isSafeInteger(lineTotal)) throw new Error(`Quantity for ${pricing.sku} is too large`);
    const lineTax = Math.round(lineTotal * pricing.taxRate / 100);

    const itemId = uuidv4();
    orderItems[itemId] = {
      orderId,
      skuId: item.skuId,
      productId: pricing.productId,
      productName: pricing.productName,
      sku: pricing.sku,
      quantity: item.quantity,
      unitPricePaise: pricing.sellingPrice,
      taxRate: pricing.taxRate,
      taxPaise: lineTax,
      discountPaise: 0,
      totalPaise: lineTotal,
    };

    subtotalPaise += lineTotal;
    taxPaise += lineTax;
  }

  const totalPaise = subtotalPaise + taxPaise;
  const paymentMode = input.paymentMode ?? "PAY_LATER";
  const paymentProvider = paymentMode === "PAY_LATER" ? "KHATA" : input.paymentProofType === "CHEQUE" ? "CHEQUE" : input.paymentProofType === "ONLINE" ? "ONLINE" : "RAZORPAY";
  const khataEntryId = paymentMode === "PAY_LATER" ? uuidv4() : null;
  const initialStatus: OrderStatus = placedByDistributor ? "PENDING_CF_APPROVAL" : "PENDING_OTP";

  const initialStatusChange: OrderStatusChange = {
    from: null,
    to: initialStatus,
    changedBy: session.uid,
    changedAt: now,
    notes: placedByCf ? "Order created by C&F - awaiting distributor acceptance" : placedByDistributor ? "Order created by distributor — awaiting C&F approval" : "Order created by ASM — awaiting distributor OTP verification",
  };

  const order: Order = {
    id: orderId,
    distributorId: input.distributorId,
    sourceStoreId: input.sourceStoreId,
    asmId: input.asmId,
    placedByUid: session.uid,
    otpStatus: placedByDistributor ? "VERIFIED" : "PENDING",
    otpRequestId: null,
    otpExpiresAt: null,
    otpChannel: null,
    otpDestination: null,
    cfId,
    cfApprovalStatus: cfId || placedByDistributor ? "PENDING" : "NOT_REQUIRED",
    paymentMode,
    paymentProvider,
    paymentProofType: input.paymentProofType ?? null,
    paymentProofUrl: input.paymentProofUrl ?? null,
    paymentProofFileName: input.paymentProofFileName ?? null,
    paymentProofMimeType: input.paymentProofMimeType ?? null,
    paymentReference: input.paymentReference ?? null,
    paymentStatus: paymentMode === "PAY_LATER" ? "CREDIT_DUE" : input.paymentProofType === "ONLINE" ? "COMPLETED" : "PENDING",
    paidAmountPaise: paymentMode === "UPFRONT" && input.paymentProofType === "ONLINE" ? totalPaise : 0,
    khataEntryId,
    status: initialStatus,
    subtotalPaise,
    taxPaise,
    discountPaise: 0,
    totalPaise,
    notes: input.notes ?? null,
    idempotencyKey: input.idempotencyKey,
    createdAt: now,
    updatedAt: now,
    statusHistory: { [initialStatusHistoryId]: initialStatusChange },
    items: orderItems,
  };

  // Write order and items atomically
  const updates: Record<string, unknown> = {
    [`orders/${orderId}`]: order,
    [`ordersByDistributor/${input.distributorId}/${orderId}`]: {
      orderId, status: initialStatus, totalPaise, createdAt: now,
    },
    [`ordersByStatus/${initialStatus}/${orderId}`]: {
      orderId, distributorId: input.distributorId, createdAt: now,
    },
    [`idempotencyKeys/order/${input.idempotencyKey}`]: { orderId, createdAt: now },
  };

  // Reserve this idempotency key before the multi-location write. Without a
  // transactional claim, two simultaneous taps can both pass the initial read
  // and create separate orders even though sequential retries are safe.
  const idempotencyRef = adminDb.ref(`idempotencyKeys/order/${input.idempotencyKey}`);
  const claim = await idempotencyRef.transaction((current) => current
    ? undefined
    : { orderId, state: "PROCESSING", createdAt: now });
  if (!claim.committed) {
    const existingOrderId = String(claim.snapshot.val()?.orderId || "");
    const existingOrder = existingOrderId ? await waitForIdempotentOrder(existingOrderId) : null;
    if (existingOrder) return { orderId: existingOrder.id, status: existingOrder.status };
    throw new Error("This order request is already being processed. Please wait a moment and refresh.");
  }

  try {
    // Khata balance must be incremented atomically AFTER the idempotency claim,
    // otherwise a duplicate request would debit the balance twice.
    if (placedByDistributor && paymentMode === "PAY_LATER" && khataEntryId) {
      const balanceResult = await adminDb.ref(`khataBalances/${input.distributorId}`).transaction((current) => {
        const currentBalance = current && typeof current.balancePaise !== "undefined"
          ? finiteNumber(current.balancePaise, 0) ?? 0
          : 0;
        return {
          storeId: input.distributorId,
          balancePaise: currentBalance + totalPaise,
          updatedAt: now,
        };
      });
      const balanceAfter = finiteNumber(
        (balanceResult.snapshot.val() as { balancePaise?: unknown } | null)?.balancePaise,
        0,
      ) ?? 0;
      updates[`khataLedger/${input.distributorId}/${khataEntryId}`] = {
        id: khataEntryId,
        storeId: input.distributorId,
        orderId,
        type: "DEBIT",
        amountPaise: totalPaise,
        balanceAfterPaise: balanceAfter,
        notes: input.notes ?? "Order placed on khata",
        createdBy: session.uid,
        createdAt: now,
      } as KhataLedgerEntry;
    }

    await adminDb.ref().update(updates);
  } catch (error) {
    // Release only our own incomplete claim so a corrected retry can proceed.
    await idempotencyRef.transaction((current) => current?.orderId === orderId ? null : undefined)
      .catch(() => undefined);
    throw error;
  }

  await writeAuditLog({
    actorId: session.uid,
    action: "ORDER_CREATED",
    entityType: "ORDER",
    entityId: orderId,
    after: { status: initialStatus, distributorId: input.distributorId, asmId: input.asmId, totalPaise },
  }).catch((error) => console.error("[Order] Failed to write creation audit log:", error));

  let notificationDelivery: OrderResult["notificationDelivery"];
  if (!placedByDistributor) {
    notificationDelivery = await sendOrderApprovalNotification({
      orderId,
      distributor,
      items: Object.values(orderItems),
      totalPaise,
    });
  }

  // Distributor ordered for its own stock: ring the ASM who looks after it.
  if (placedByDistributor) {
    await notifyAsmsOfSelfOrder({
      orderId,
      storeId: input.distributorId,
      items: Object.values(orderItems).map((item) => ({ skuId: item.skuId, quantity: item.quantity })),
      totalPaise,
    });
  }

  // Notify C&F if assigned (not when the C&F placed the order themselves)
  if (cfId && !placedByCf) {
    try {
      const cfSnap = await adminDb.ref(`users/${cfId}`).get();
      if (cfSnap.exists() && cfSnap.val().email) {
        const { sendNotificationEmail } = await import("@/lib/mail/mailer");
        await sendNotificationEmail({
          to: cfSnap.val().email,
          subject: `Pending Order #${orderId.slice(0, 8)}`,
          title: placedByDistributor ? "New Order Awaiting Approval" : "New Order Awaiting OTP",
          message: placedByDistributor
            ? `A new order of ${formatAmount(totalPaise)} has been placed by ${distributor.name} and is ready for your approval.`
            : `A new order of ${formatAmount(totalPaise)} for ${distributor.name} is pending distributor OTP verification. You'll be notified when it's ready for your approval.`,
        });
      }
    } catch (e) { console.error('[Order] CF notification failed:', e); }
  }

  return { orderId, status: initialStatus, notificationDelivery };
}

function formatAmount(paise: number): string {
  return '₹' + (paise / 100).toLocaleString('en-IN');
}

// ─── Approve Order (reserves inventory) ──────────────────────

export async function approveOrder(orderId: string, session: SessionData, notes?: string | null): Promise<OrderResult> {
  const orderSnap = await adminDb.ref(`orders/${orderId}`).get();
  if (!orderSnap.exists()) throw new Error("Order not found");
  const order = orderSnap.val() as Order;

  if (!["PENDING_CF_APPROVAL", "OTP_VERIFIED"].includes(order.status)) {
    throw new Error(`Cannot approve order in status: ${order.status}`);
  }
  if (order.asmId && order.otpStatus !== "VERIFIED") {
    throw new Error("Distributor Firebase OTP approval is required before C&F approval");
  }

  // Link the warehouse as late as approval so warehouse setup never blocks
  // distributors or ASMs from submitting a valid order.
  const sourceStoreId = await resolveOrderSourceStore(order);

  // Reserve inventory when a tracked source warehouse is configured.
  const itemsSnap = await adminDb.ref(`orders/${orderId}/items`).get();
  const items = itemsSnap.val() as Record<string, OrderItem> | null;

  if (items && sourceStoreId) {
    for (const item of Object.values(items)) {
      await reserveInventory({
        storeId: sourceStoreId,
        skuId: item.skuId,
        orderId,
        quantity: item.quantity,
        idempotencyKey: `approve-${orderId}-${item.skuId}`,
        performedBy: session.uid,
      });
    }
  }

  const approvalNotes = sourceStoreId
    ? notes
    : [notes, "Inventory reservation skipped because no distribution warehouse is configured"].filter(Boolean).join(" · ");
  return transitionOrder(orderId, "CF_APPROVED", session, approvalNotes);
}

// ─── Transition Order ────────────────────────────────────────

export async function transitionOrder(
  orderId: string,
  toStatus: OrderStatus,
  session: SessionData,
  notes?: string | null
): Promise<OrderResult> {
  const orderRef = adminDb.ref(`orders/${orderId}`);
  const orderSnap = await orderRef.get();
  if (!orderSnap.exists()) throw new Error("Order not found");

  const order = orderSnap.val() as Order;
  const fromStatus = order.status;
  const now = new Date().toISOString();
  const statusHistoryId = uuidv4();

  validateOrderTransition(fromStatus, toStatus);

  const statusChange: OrderStatusChange = {
    from: fromStatus,
    to: toStatus,
    changedBy: session.uid,
    changedAt: now,
    notes: notes ?? null,
  };

  const updates: Record<string, unknown> = {
    [`orders/${orderId}/status`]: toStatus,
    [`orders/${orderId}/updatedAt`]: now,
    [`orders/${orderId}/statusHistory/${statusHistoryId}`]: statusChange,
    [`ordersByDistributor/${order.distributorId}/${orderId}/status`]: toStatus,
  };

  if (toStatus === "CF_APPROVED") updates[`orders/${orderId}/cfApprovalStatus`] = "APPROVED";
  if (toStatus === "CF_REJECTED") updates[`orders/${orderId}/cfApprovalStatus`] = "REJECTED";

  // Remove from old status index, add to new
  updates[`ordersByStatus/${fromStatus}/${orderId}`] = null;
  updates[`ordersByStatus/${toStatus}/${orderId}`] = {
    orderId,
    distributorId: order.distributorId,
    createdAt: now,
  };

  await adminDb.ref().update(updates);

  await writeAuditLog({
    actorId: session.uid,
    action: "ORDER_STATUS_CHANGE",
    entityType: "ORDER",
    entityId: orderId,
    before: { status: fromStatus },
    after: { status: toStatus, notes: notes ?? null },
  }).catch((error) => console.error("[Order] Failed to write transition audit log:", error));

  await notifyOrderParticipants({ ...order, status: toStatus }, toStatus, session.uid)
    .catch((error) => console.error("[Order] Failed to notify participants:", error));

  return { orderId, status: toStatus };
}

// ─── Cancel Order (releases reservations) ────────────────────

export async function cancelOrder(orderId: string, session: SessionData, notes?: string | null): Promise<OrderResult> {
  const orderSnap = await adminDb.ref(`orders/${orderId}`).get();
  if (!orderSnap.exists()) throw new Error("Order not found");
  const order = orderSnap.val() as Order;

  // Release reservations if order was approved/allocated
  if (order.sourceStoreId && ["CF_APPROVED", "APPROVED", "ALLOCATED", "PICKING", "PACKED"].includes(order.status)) {
    const itemsSnap = await adminDb.ref(`orders/${orderId}/items`).get();
    const items = itemsSnap.val() as Record<string, OrderItem> | null;

    if (items) {
      for (const item of Object.values(items)) {
        try {
          await releaseInventoryReservation({
            storeId: order.sourceStoreId,
            skuId: item.skuId,
            orderId,
            performedBy: session.uid,
          });
        } catch {
          // Reservation might not exist — continue
        }
      }
    }
  }

  return transitionOrder(orderId, "CANCELLED", session, notes);
}

// ─── Reject Order ────────────────────────────────────────────

export async function rejectOrder(orderId: string, session: SessionData, notes?: string | null): Promise<OrderResult> {
  const orderSnap = await adminDb.ref(`orders/${orderId}`).get();
  if (!orderSnap.exists()) throw new Error("Order not found");
  const order = orderSnap.val() as Order;

  // Release reservations if any
  if (order.sourceStoreId && ["CF_APPROVED", "APPROVED", "ALLOCATED", "PICKING", "PACKED"].includes(order.status)) {
    const itemsSnap = await adminDb.ref(`orders/${orderId}/items`).get();
    const items = itemsSnap.val() as Record<string, OrderItem> | null;
    if (items) {
      for (const item of Object.values(items)) {
        try {
          await releaseInventoryReservation({
            storeId: order.sourceStoreId,
            skuId: item.skuId,
            orderId,
            performedBy: session.uid,
          });
        } catch {
          // continue
        }
      }
    }
  }

  return transitionOrder(orderId, "REJECTED", session, notes);
}

// ─── Fulfill Order (ship from distribution) ──────────────────

export async function fulfillOrder(
  orderId: string,
  session: SessionData,
  trackingNumber?: string | null,
  carrier?: string | null
): Promise<OrderResult> {
  const orderSnap = await adminDb.ref(`orders/${orderId}`).get();
  if (!orderSnap.exists()) throw new Error("Order not found");
  const order = orderSnap.val() as Order;

  if (order.status !== "PACKED") {
    throw new Error(`Cannot fulfill order in status: ${order.status}`);
  }

  const itemsSnap = await adminDb.ref(`orders/${orderId}/items`).get();
  const items = itemsSnap.val() as Record<string, OrderItem> | null;

  if (items && order.sourceStoreId) {
    for (const item of Object.values(items)) {
      await fulfillFromReserved({
        storeId: order.sourceStoreId,
        skuId: item.skuId,
        orderId,
        quantity: item.quantity,
        idempotencyKey: `fulfill-${orderId}-${item.skuId}`,
        performedBy: session.uid,
      });
    }
  }

  // Update fulfillment record
  const fulfillmentUpdates: Record<string, unknown> = {
    [`fulfillments/${orderId}/status`]: "SHIPPED",
    [`fulfillments/${orderId}/shippedBy`]: session.uid,
    [`fulfillments/${orderId}/shippedAt`]: new Date().toISOString(),
  };
  if (trackingNumber) fulfillmentUpdates[`fulfillments/${orderId}/trackingNumber`] = trackingNumber;
  if (carrier) fulfillmentUpdates[`fulfillments/${orderId}/carrier`] = carrier;

  await adminDb.ref().update(fulfillmentUpdates);

  return transitionOrder(orderId, "SHIPPED", session, null);
}

// ─── Deliver Order (receive into customer store) ─────────────

export async function deliverOrder(orderId: string, session: SessionData): Promise<OrderResult> {
  const orderSnap = await adminDb.ref(`orders/${orderId}`).get();
  if (!orderSnap.exists()) throw new Error("Order not found");
  const order = orderSnap.val() as Order;

  if (order.status !== "SHIPPED") {
    throw new Error(`Cannot deliver order in status: ${order.status}`);
  }

  // Receive inventory into distributor
  const itemsSnap = await adminDb.ref(`orders/${orderId}/items`).get();
  const items = itemsSnap.val() as Record<string, OrderItem> | null;

  if (items) {
    for (const item of Object.values(items)) {
      await receiveInventory({
        storeId: order.distributorId,
        skuId: item.skuId,
        movementType: "PURCHASE",
        quantity: item.quantity,
        referenceType: "ORDER",
        referenceId: orderId,
        idempotencyKey: `deliver-${orderId}-${item.skuId}`,
        performedBy: session.uid,
      });
    }
  }

  await adminDb.ref(`fulfillments/${orderId}`).update({
    deliveredAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });

  return transitionOrder(orderId, "DELIVERED", session, null);
}

// ─── Get Order ───────────────────────────────────────────────

export async function getOrder(orderId: string): Promise<Order | null> {
  const snapshot = await adminDb.ref(`orders/${orderId}`).get();
  if (!snapshot.exists()) return null;
  return snapshot.val() as Order;
}

// ─── Get Orders By Distributor ───────────────────────────────

export async function getOrdersByDistributor(distributorId: string): Promise<Order[]> {
  const directSnap = await adminDb.ref("orders").orderByChild("distributorId").equalTo(distributorId).once("value");
  if (directSnap.exists()) {
    const orders = Object.values(directSnap.val() as Record<string, Order>);
    return orders.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  const snapshot = await adminDb.ref(`ordersByDistributor/${distributorId}`).get();
  if (!snapshot.exists()) return [];
  const entries = snapshot.val() as Record<string, { orderId: string }>;
  const orders = (await Promise.all(Object.values(entries).map((entry) => getOrder(entry.orderId)))).filter((order): order is Order => Boolean(order));
  return orders.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

// ─── Get Orders By ASM ───────────────────────────────────────

export async function getOrdersByAsm(asmId: string): Promise<Order[]> {
  const snap = await adminDb.ref("orders").orderByChild("asmId").equalTo(asmId).once("value");
  if (!snap.exists()) return [];
  const orders = Object.values(snap.val() as Record<string, Order>);
  return orders.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

// ─── Get Orders By C&F ───────────────────────────────────────

export async function getOrdersByCf(cfId: string): Promise<Order[]> {
  const snap = await adminDb.ref("orders").orderByChild("cfId").equalTo(cfId).once("value");
  if (!snap.exists()) return [];
  const orders = Object.values(snap.val() as Record<string, Order>).filter((order) => order.otpStatus !== "PENDING");
  return orders.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

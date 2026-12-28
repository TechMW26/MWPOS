import { v4 as uuidv4 } from "uuid";
import { adminDb } from "@/lib/db/admin";
import { getFirebaseAdminMessaging } from "@/lib/firebase/admin-auth";
import type { Order, Store, User } from "@/types/models";
import type { OrderStatus } from "@/types";

const meaningful: Partial<Record<OrderStatus, string>> = {
  OTP_VERIFIED: "Distributor verified the order",
  PENDING_CF_APPROVAL: "Order accepted by distributor - now with C&F",
  CF_APPROVED: "Order forwarded to company - being packed",
  CF_REJECTED: "Order rejected by C&F",
  ALLOCATED: "Order approved by company - being packed",
  PACKED: "Order packed",
  SHIPPED: "Order shipped",
  DELIVERED: "Order delivered",
  CANCELLED: "Order cancelled",
  REJECTED: "Order rejected",
};

export async function notifyOrderParticipants(order: Order, status: OrderStatus, actorUid: string) {
  const title = meaningful[status];
  if (!title) return;
  const storeSnap = await adminDb.ref(`stores/${order.distributorId}`).get();
  const store = storeSnap.val() as Store | null;
  const recipients = new Map<string, string>();
  if (store?.ownerUid) recipients.set(store.ownerUid, `/storefront/orders/${order.id}`);
  if (order.asmId) recipients.set(order.asmId, `/asm/orders/${order.id}`);
  if (order.cfId) recipients.set(order.cfId, `/cf/orders/${order.id}`);
  const forwardedTo = (order as Order & { forwardedToAdminId?: string | null }).forwardedToAdminId;
  if (forwardedTo) recipients.set(forwardedTo, `/admin/orders/${order.id}`);
  recipients.delete(actorUid);
  const body = `${store?.name || "Distributor"} · Order #${order.id.slice(0, 8)} · ₹${((order.totalPaise || 0) / 100).toLocaleString("en-IN")}`;
  const now = new Date().toISOString();
  await Promise.all(Array.from(recipients).map(async ([uid, link]) => {
    const userSnap = await adminDb.ref(`users/${uid}`).get();
    const user = userSnap.exists() ? userSnap.val() as User : null;
    const id = uuidv4();
    await adminDb.ref(`notifications/${uid}/${id}`).set({ id, uid, title, body, type: status.includes("REJECT") || status === "CANCELLED" ? "WARNING" : "INFO", read: false, link, createdAt: now });
    const tokenRecord = (user as (User & { fcmTokens?: Record<string, { token?: string }> }) | null)?.fcmTokens || {};
    const tokens = Array.from(new Set(Object.values(tokenRecord).map((entry) => entry.token).filter((token): token is string => Boolean(token)))).slice(0, 500);
    if (tokens.length) await getFirebaseAdminMessaging().sendEachForMulticast({ tokens, notification: { title, body }, data: { orderId: order.id, click_action: link, type: "ORDER_STATUS" }, webpush: { fcmOptions: { link } } });
  }));
}

// --- Distributor placed an order for itself: tell its ASM(s), loudly ---
// Assigned ASM if the distributor has one, otherwise every approved ASM whose
// district covers it. Never throws: an order must not fail because of an alert.
export async function notifyAsmsOfSelfOrder(input: {
  orderId: string;
  storeId: string;
  items: Array<{ skuId: string; quantity: number }>;
  totalPaise: number;
}): Promise<number> {
  try {
    const [{ asmCoversStore }, { listUsers }, { loadPiecesPerBox, splitBoxes }] = await Promise.all([
      import("@/lib/auth/authorization"),
      import("@/lib/services/user-service"),
      import("@/lib/services/distributor-insights"),
    ]);
    const store = (await adminDb.ref(`stores/${input.storeId}`).get()).val() as Store | null;
    if (!store) return 0;

    let asms: User[] = [];
    if (store.asmId) {
      const asm = (await adminDb.ref(`users/${store.asmId}`).get()).val() as User | null;
      if (asm) asms = [asm];
    } else {
      asms = (await listUsers({ role: "ASM" }))
        .filter((asm) => asm.approvalStatus !== "PENDING" && asm.approvalStatus !== "REJECTED")
        .filter((asm) => asmCoversStore(asm, store));
    }
    if (!asms.length) return 0;

    const perBox = await loadPiecesPerBox(input.items.map((item) => item.skuId));
    let boxes = 0;
    let loose = 0;
    for (const item of input.items) {
      const split = splitBoxes(item.quantity, perBox.get(item.skuId) ?? 1);
      boxes += split.boxes;
      loose += split.loose;
    }
    const size = [boxes ? `${boxes} box${boxes === 1 ? "" : "es"}` : "", loose ? `${loose} pcs` : ""].filter(Boolean).join(" + ") || "Order";
    const title = `New order from ${store.name}`;
    const body = `${store.code ? `${store.code} \u00B7 ` : ""}${size} \u00B7 \u20B9${(input.totalPaise / 100).toLocaleString("en-IN")} \u00B7 #${input.orderId.slice(0, 8)}`;
    const link = `/asm/distributors/${store.id}?order=${encodeURIComponent(input.orderId)}`;
    const tag = `self-order-${input.orderId}`;
    const now = new Date().toISOString();

    await Promise.all(asms.map(async (asm) => {
      const id = uuidv4();
      await adminDb.ref(`notifications/${asm.uid}/${id}`).set({ id, uid: asm.uid, title, body, type: "INFO", read: false, link, createdAt: now });
      const tokenRecord = (asm as User & { fcmTokens?: Record<string, { token?: string }> }).fcmTokens || {};
      const tokens = Array.from(new Set(Object.values(tokenRecord).map((entry) => entry?.token).filter((token): token is string => Boolean(token)))).slice(0, 500);
      if (!tokens.length) return;
      await getFirebaseAdminMessaging().sendEachForMulticast({
        tokens,
        notification: { title, body },
        data: { orderId: input.orderId, storeId: store.id, click_action: link, type: "SELF_ORDER", tag },
        android: { priority: "high", notification: { sound: "default", tag, defaultVibrateTimings: true } },
        apns: { payload: { aps: { sound: "default" } } },
        webpush: {
          headers: { Urgency: "high" },
          notification: { tag, renotify: true, requireInteraction: true, vibrate: [300, 120, 300, 120, 300], icon: "/MW_POS.png", badge: "/MW_POS.png" },
          fcmOptions: { link },
        },
      }).catch((error) => console.error("[Order] ASM push failed:", error instanceof Error ? error.message : error));
    }));
    return asms.length;
  } catch (error) {
    console.error("[Order] Failed to notify ASM of self order:", error instanceof Error ? error.message : error);
    return 0;
  }
}

// --- C&F paused / resumed an order: tell the distributor, its ASM and every Admin ---
export async function notifyOrderPause(order: Order, paused: boolean, reason: string, actorUid: string): Promise<void> {
  const store = (await adminDb.ref(`stores/${order.distributorId}`).get()).val() as Store | null;
  const recipients = new Map<string, string>();
  if (store?.ownerUid) recipients.set(store.ownerUid, `/storefront/orders/${order.id}`);
  if (order.asmId) recipients.set(order.asmId, `/asm/orders/${order.id}`);
  const { listUsers } = await import("@/lib/services/user-service");
  const admins = await listUsers({ role: "ADMIN" }).catch(() => [] as User[]);
  for (const admin of admins) if (admin.isActive !== false) recipients.set(admin.uid, `/admin/orders/${order.id}`);
  recipients.delete(actorUid);

  const title = paused ? "Order paused by C&F" : "Order resumed by C&F";
  const body = paused
    ? `${store?.name || "Distributor"} \u00B7 #${order.id.slice(0, 8)} \u00B7 Reason: ${reason}`
    : `${store?.name || "Distributor"} \u00B7 #${order.id.slice(0, 8)} \u00B7 Order is moving again`;
  const now = new Date().toISOString();

  await Promise.all(Array.from(recipients).map(async ([uid, link]) => {
    try {
      const id = uuidv4();
      await adminDb.ref(`notifications/${uid}/${id}`).set({ id, uid, title, body, type: paused ? "WARNING" : "INFO", read: false, link, createdAt: now });
      const user = (await adminDb.ref(`users/${uid}`).get()).val() as (User & { fcmTokens?: Record<string, { token?: string }> }) | null;
      const tokens = Array.from(new Set(Object.values(user?.fcmTokens || {}).map((entry) => entry?.token).filter((token): token is string => Boolean(token)))).slice(0, 500);
      if (!tokens.length) return;
      const tag = `order-pause-${order.id}`;
      await getFirebaseAdminMessaging().sendEachForMulticast({
        tokens,
        notification: { title, body },
        data: { orderId: order.id, click_action: link, type: paused ? "ORDER_PAUSED" : "ORDER_RESUMED", tag },
        android: { priority: "high", notification: { sound: "default", tag } },
        webpush: { headers: { Urgency: "high" }, notification: { tag, renotify: true }, fcmOptions: { link } },
      });
    } catch (error) {
      console.error("[Order] pause notification failed for", uid, error instanceof Error ? error.message : error);
    }
  }));
}

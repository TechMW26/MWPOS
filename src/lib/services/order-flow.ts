import { adminDb } from "@/lib/db/admin";
import { canViewOrder } from "@/lib/orders/access";
import { deliverOrder, fulfillOrder, getOrder, transitionOrder } from "@/lib/services/order-service";
import { listUsers } from "@/lib/services/user-service";
import type { Order, SessionData } from "@/types/models";

// Company order flow:
//   ASM order -> distributor accepts -> PENDING_CF_APPROVAL (with C&F)
//   C&F forwards to one Admin -> CF_APPROVED ("forwarded to company")
//   Admin approves -> ALLOCATED -> Admin marks PACKED -> Admin marks SHIPPED
//   ASM (or the distributor when there is no ASM) confirms -> DELIVERED
export type FlowAction = "FORWARD" | "REJECT" | "APPROVE" | "PACK" | "SHIP" | "DELIVER";

export type FlowOrder = Order & { forwardedToAdminId?: string | null; forwardedToAdminName?: string | null };

function isAdminForOrder(session: SessionData, order: FlowOrder): boolean {
  if (session.role === "SUPERADMIN") return true;
  // Orders forwarded before this flow existed have no admin: any admin may handle them.
  return session.role === "ADMIN" && (!order.forwardedToAdminId || order.forwardedToAdminId === session.uid);
}

export function allowedFlowActions(session: SessionData, order: FlowOrder): FlowAction[] {
  if (!canViewOrder(session, order)) return [];
  const actions: FlowAction[] = [];
  const isOwnCf = session.role === "C_AND_F" && order.cfId === session.uid;
  if ((isOwnCf || session.role === "SUPERADMIN") && ["PENDING_CF_APPROVAL", "OTP_VERIFIED"].includes(order.status)) actions.push("FORWARD", "REJECT");
  if (isAdminForOrder(session, order)) {
    if (order.status === "CF_APPROVED") actions.push("APPROVE");
    if (["ALLOCATED", "PICKING"].includes(order.status)) actions.push("PACK");
    if (order.status === "PACKED") actions.push("SHIP");
  }
  if (order.status === "SHIPPED") {
    const asmConfirms = session.role === "ASM" && Boolean(order.asmId) && (order.asmId === session.uid || order.placedByUid === session.uid);
    const distributorConfirms = session.role === "DISTRIBUTOR" && !order.asmId;
    if (asmConfirms || distributorConfirms || session.role === "SUPERADMIN") actions.push("DELIVER");
  }
  return actions;
}

export async function listActiveAdmins(): Promise<Array<{ uid: string; name: string }>> {
  const admins = await listUsers({ role: "ADMIN" });
  return admins.filter((user) => user.isActive !== false).map((user) => ({ uid: user.uid, name: user.displayName || user.phone || "Admin" })).sort((a, b) => a.name.localeCompare(b.name));
}

export async function runFlowAction(session: SessionData, orderId: string, action: FlowAction, options: { adminId?: string; notes?: string } = {}) {
  const order = (await getOrder(orderId)) as FlowOrder | null;
  if (!order) throw new FlowError("Order not found", 404);
  if (!allowedFlowActions(session, order).includes(action)) throw new FlowError("You cannot do this on this order right now", 403);
  const note = options.notes?.trim().slice(0, 500) || null;

  switch (action) {
    case "FORWARD": {
      const admin = (await listActiveAdmins()).find((item) => item.uid === options.adminId);
      if (!admin) throw new FlowError("Choose an active Admin to forward to", 400);
      const now = new Date().toISOString();
      // Save the receiving admin first, so the notification for this step reaches them too.
      await adminDb.ref(`orders/${order.id}`).update({ forwardedToAdminId: admin.uid, forwardedToAdminName: admin.name, forwardedBy: session.uid, forwardedAt: now });
      // Forwarding does not reserve C&F stock: the goods come from the company.
      if (order.status === "OTP_VERIFIED") await transitionOrder(order.id, "PENDING_CF_APPROVAL", session, "Accepted by distributor");
      return transitionOrder(order.id, "CF_APPROVED", session, [`Forwarded to ${admin.name}`, note].filter(Boolean).join(" · "));
    }
    case "REJECT":
      if (order.status === "OTP_VERIFIED") await transitionOrder(order.id, "PENDING_CF_APPROVAL", session, "Accepted by distributor");
      return transitionOrder(order.id, "CF_REJECTED", session, note || "Rejected by C&F");
    case "APPROVE":
      return transitionOrder(order.id, "ALLOCATED", session, note || "Approved by company");
    case "PACK":
      return transitionOrder(order.id, "PACKED", session, note || "Packed");
    case "SHIP":
      return fulfillOrder(order.id, session);
    case "DELIVER":
      return deliverOrder(order.id, session);
  }
}

// Orders an admin still has to act on (forwarded to them, not yet shipped).
export async function listForwardedToAdmin(session: SessionData): Promise<FlowOrder[]> {
  const statuses = ["CF_APPROVED", "ALLOCATED", "PICKING", "PACKED"];
  const ids = new Set<string>();
  for (const status of statuses) {
    const index = (await adminDb.ref(`ordersByStatus/${status}`).get()).val() as Record<string, unknown> | null;
    Object.keys(index ?? {}).forEach((id) => ids.add(id));
  }
  const orders = (await Promise.all(Array.from(ids).map((id) => getOrder(id)))) as Array<FlowOrder | null>;
  return orders
    .filter((order): order is FlowOrder => Boolean(order) && statuses.includes(order!.status) && allowedFlowActions(session, order!).length > 0)
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
    .slice(0, 50);
}

export class FlowError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
  }
}
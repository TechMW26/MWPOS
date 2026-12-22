import { NextResponse } from "next/server";
import { v4 as uuidv4 } from "uuid";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { adminDb } from "@/lib/db/admin";
import { canSessionVerifyDistributorOrder } from "@/lib/orders/workflow";
import { approveOrder, cancelOrder } from "@/lib/services/order-service";
import { writeAuditLog } from "@/lib/services/audit-service";
import { notifyOrderParticipants } from "@/lib/notifications/order-events";
import type { KhataLedgerEntry, Order } from "@/types/models";

const schema = z.object({ orderId: z.string().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/), decision: z.enum(["ACCEPT", "CANCEL"]) });

// One-tap accept / cancel of an ASM-placed order by its linked distributor.
// Mirrors /api/orders/otp-verify after verification; the distributor is already phone-verified at login.
export async function POST(request: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  if (session.role !== "DISTRIBUTOR") return NextResponse.json({ message: "Only distributors can do this" }, { status: 403 });

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ message: "Invalid request" }, { status: 400 });
  const { orderId, decision } = parsed.data;

  const orderSnap = await adminDb.ref(`orders/${orderId}`).get();
  if (!orderSnap.exists()) return NextResponse.json({ message: "Order not found" }, { status: 404 });
  const order = orderSnap.val() as Order;
  if (!canSessionVerifyDistributorOrder(session, order)) return NextResponse.json({ message: "This order is not yours" }, { status: 403 });
  if (order.status !== "PENDING_OTP" || order.otpStatus === "VERIFIED") {
    return NextResponse.json({ message: "This order is no longer waiting for you" }, { status: 409 });
  }

  // Claim the order so a double tap (or accept + cancel together) cannot run twice.
  const claimRef = adminDb.ref(`orders/${orderId}/otpStatus`);
  const previous = order.otpStatus ?? null;
  const claim = await claimRef.transaction((current) => (current === "VERIFIED" || current === "PROCESSING" ? undefined : "PROCESSING"));
  if (!claim.committed) return NextResponse.json({ message: "This order is already being processed" }, { status: 409 });

  try {
    if (decision === "CANCEL") {
      const result = await cancelOrder(orderId, session, "Cancelled by distributor");
      await claimRef.set(previous);
      return NextResponse.json(result);
    }

    const now = new Date().toISOString();
    const nextStatus = order.cfId ? "PENDING_CF_APPROVAL" : "OTP_VERIFIED";
    const updates: Record<string, unknown> = {
      [`orders/${order.id}/otpStatus`]: "VERIFIED",
      [`orders/${order.id}/otpChannel`]: null,
      [`orders/${order.id}/otpExpiresAt`]: null,
      [`orders/${order.id}/otpVerifiedAt`]: now,
      [`orders/${order.id}/otpVerifiedBy`]: session.uid,
      [`orders/${order.id}/status`]: nextStatus,
      [`orders/${order.id}/updatedAt`]: now,
      [`orders/${order.id}/statusHistory/${uuidv4()}`]: { from: order.status, to: "OTP_VERIFIED", changedBy: session.uid, changedAt: now, notes: "Accepted by distributor in app (one tap)" },
      [`ordersByDistributor/${order.distributorId}/${order.id}/status`]: nextStatus,
      [`ordersByStatus/${order.status}/${order.id}`]: null,
      [`ordersByStatus/${nextStatus}/${order.id}`]: { orderId: order.id, distributorId: order.distributorId, createdAt: now },
    };
    if (order.cfId) {
      updates[`orders/${order.id}/statusHistory/${uuidv4()}`] = { from: "OTP_VERIFIED", to: "PENDING_CF_APPROVAL", changedBy: session.uid, changedAt: now, notes: "Distributor accepted; awaiting C&F approval" };
    }

    if (order.paymentMode === "PAY_LATER" && order.khataEntryId) {
      const ledgerPath = `khataLedger/${order.distributorId}/${order.khataEntryId}`;
      if (!(await adminDb.ref(ledgerPath).get()).exists()) {
        const balance = await adminDb.ref(`khataBalances/${order.distributorId}`).transaction((current) => ({
          storeId: order.distributorId,
          balancePaise: (Number(current?.balancePaise) || 0) + order.totalPaise,
          updatedAt: now,
        }));
        const entry: KhataLedgerEntry = {
          id: order.khataEntryId,
          storeId: order.distributorId,
          orderId: order.id,
          type: "DEBIT",
          amountPaise: order.totalPaise,
          balanceAfterPaise: Number((balance.snapshot.val() as { balancePaise?: unknown } | null)?.balancePaise) || 0,
          notes: order.notes || "ASM order accepted by distributor",
          createdBy: session.uid,
          createdAt: now,
        };
        updates[ledgerPath] = entry;
      }
    }

    await adminDb.ref().update(updates);
    await writeAuditLog({
      actorId: session.uid,
      action: "OTP_VERIFIED",
      entityType: "ORDER",
      entityId: order.id,
      before: { otpStatus: order.otpStatus, status: order.status },
      after: { otpStatus: "VERIFIED", status: nextStatus, provider: "ONE_TAP_ACCEPT" },
    }).catch((error) => console.error("[Distributor decision] Audit log failed:", error));
    await notifyOrderParticipants({ ...order, otpStatus: "VERIFIED", status: nextStatus }, nextStatus, session.uid)
      .catch((error) => console.error("[Distributor decision] Notification failed:", error));
    // The C&F placed this order, so their approval is already given: approve it now.
    // If approval fails (e.g. not enough stock) the order simply waits for the C&F as usual.
    if (order.cfId && order.placedByUid === order.cfId) {
      try {
        const approved = await approveOrder(order.id, session, "Placed by C&F and accepted by distributor");
        return NextResponse.json({ orderId: order.id, status: approved.status });
      } catch (approveError) {
        console.error("[Distributor decision] Auto-approval of C&F order failed:", approveError);
      }
    }
    return NextResponse.json({ orderId: order.id, status: nextStatus });
  } catch (error) {
    await claimRef.set(previous).catch(() => {});
    console.error("[Distributor decision] Failed:", error);
    return NextResponse.json({ message: error instanceof Error ? error.message : "Could not update the order" }, { status: 500 });
  }
}
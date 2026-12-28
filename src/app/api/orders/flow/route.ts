import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { getOrder } from "@/lib/services/order-service";
import { pauseOf } from "@/lib/orders/pause-reasons";
import { allowedFlowActions, FlowError, listActiveAdmins, listForwardedToAdmin, runFlowAction, type FlowAction, type FlowOrder } from "@/lib/services/order-flow";

const ACTIONS: FlowAction[] = ["FORWARD", "REJECT", "APPROVE", "PACK", "SHIP", "DELIVER", "PAUSE", "RESUME"];

// GET ?orderId=...  -> what the logged-in user can do next on this order (+ admins to forward to)
// GET ?mine=1       -> orders forwarded to the logged-in admin that still need action
// GET ?admins=1     -> active Admins a C&F can forward to
export async function GET(request: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  try {
    const url = new URL(request.url);
    if (url.searchParams.get("admins")) {
      if (!["C_AND_F", "SUPERADMIN"].includes(session.role)) return NextResponse.json([]);
      return NextResponse.json(await listActiveAdmins());
    }
    if (url.searchParams.get("mine")) {
      if (!["ADMIN", "SUPERADMIN"].includes(session.role)) return NextResponse.json([]);
      const orders = await listForwardedToAdmin(session);
      return NextResponse.json(orders.map((order) => ({ id: order.id, status: order.status, totalPaise: order.totalPaise, updatedAt: order.updatedAt, actions: allowedFlowActions(session, order) })));
    }
    const orderId = url.searchParams.get("orderId");
    if (!orderId) return NextResponse.json({ message: "orderId is required" }, { status: 400 });
    const order = (await getOrder(orderId)) as FlowOrder | null;
    if (!order) return NextResponse.json({ message: "Order not found" }, { status: 404 });
    const actions = allowedFlowActions(session, order);
    const admins = actions.includes("FORWARD") ? await listActiveAdmins() : [];
    return NextResponse.json({ actions, admins, forwardedToAdminName: order.forwardedToAdminName ?? null, pause: pauseOf(order) });
  } catch (error) {
    console.error("[Order flow] GET failed", error);
    return NextResponse.json({ message: "Could not load order actions. Please try again." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  try {
    const body = await request.json().catch(() => null) as { orderId?: unknown; action?: unknown; adminId?: unknown; notes?: unknown; reason?: unknown } | null;
    const orderId = typeof body?.orderId === "string" ? body.orderId : "";
    const action = ACTIONS.find((item) => item === body?.action);
    if (!orderId || !action) return NextResponse.json({ message: "orderId and a valid action are required" }, { status: 400 });
    const result = await runFlowAction(session, orderId, action, {
      adminId: typeof body?.adminId === "string" ? body.adminId : undefined,
      notes: typeof body?.notes === "string" ? body.notes : undefined,
      reason: typeof body?.reason === "string" ? body.reason : undefined,
    });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof FlowError) return NextResponse.json({ message: error.message }, { status: error.status });
    console.error("[Order flow] POST failed", error);
    return NextResponse.json({ message: error instanceof Error ? error.message : "Could not update the order" }, { status: 500 });
  }
}
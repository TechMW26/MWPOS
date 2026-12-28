import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { adminDb } from "@/lib/db/admin";
import { queryOrdersForSession } from "@/lib/orders/query";
import { canViewOrder } from "@/lib/orders/access";
import type { OrderItem, Product, User } from "@/types/models";

// Compact order cards for the simplified distributor home (name, image, status).
export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  if (session.role !== "DISTRIBUTOR") return NextResponse.json({ message: "Forbidden" }, { status: 403 });

  const cutoff = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();
  const orders = (await queryOrdersForSession(session, cutoff))
    .filter((order) => canViewOrder(session, order) && order.createdAt >= cutoff)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, 40);

  const itemsByOrder = new Map(orders.map((order) => [order.id, Object.values((order as { items?: Record<string, OrderItem> }).items ?? {})]));
  const productIds = new Set(Array.from(itemsByOrder.values()).flat().map((item) => item.productId).filter(Boolean));
  const asmIds = new Set(orders.flatMap((order) => [order.asmId, order.placedByUid]).filter((id): id is string => Boolean(id)));

  const [products, asms] = await Promise.all([
    Promise.all(Array.from(productIds, async (id) => (await adminDb.ref(`products/${id}`).get()).val() as Product | null)),
    Promise.all(Array.from(asmIds, async (id) => (await adminDb.ref(`users/${id}`).get()).val() as User | null)),
  ]);
  const imageByProduct = new Map(products.filter(Boolean).map((product) => [product!.id, product!.imageUrl ?? null]));
  const asmName = new Map(asms.filter(Boolean).map((user) => [user!.uid, user!.displayName]));
  const userRole = new Map(asms.filter(Boolean).map((user) => [user!.uid, user!.role]));

  return NextResponse.json(orders.map((order) => {
    const items = itemsByOrder.get(order.id) ?? [];
    const first = items[0];
    return {
      id: order.id,
      status: order.status,
      totalPaise: order.totalPaise,
      createdAt: order.createdAt,
      paymentMode: order.paymentMode,
      title: first ? `${first.productName}${items.length > 1 ? ` + ${items.length - 1} more` : ""}` : `Order #${order.id.slice(0, 8)}`,
      imageUrl: items.map((item) => imageByProduct.get(item.productId)).find(Boolean) ?? null,
      asmName: order.asmId ? asmName.get(order.asmId) ?? "ASM" : null,
      placedBy: order.placedByUid ? { name: asmName.get(order.placedByUid) ?? "", role: userRole.get(order.placedByUid) ?? null } : null,
      items: items.map((item) => ({ name: item.productName, sku: item.sku, quantity: item.quantity })),
      pauseReason: order.pausedAt ? order.pauseReason || "Paused" : null,
    };
  }), { headers: { "Cache-Control": "private, no-store" } });
}
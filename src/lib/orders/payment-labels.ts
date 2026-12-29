// One place for how an order's payment reads on every screen.
export type PaymentTone = "paid" | "credit" | "pending" | "failed" | "other";

export function paymentInfo(order: { paymentStatus?: string | null; paymentMode?: string | null; status?: string | null }): { label: string; tone: PaymentTone } {
  if (["CANCELLED", "REJECTED", "CF_REJECTED"].includes(order.status ?? "")) return { label: "No payment (cancelled)", tone: "other" };
  switch (order.paymentStatus) {
    case "COMPLETED": return { label: "Paid", tone: "paid" };
    case "CREDIT_DUE": return { label: "On Khata (due)", tone: "credit" };
    case "PENDING": return { label: order.paymentMode === "UPFRONT" ? "Payment to verify" : "Payment pending", tone: "pending" };
    case "FAILED": return { label: "Payment failed", tone: "failed" };
    case "REFUNDED": return { label: "Refunded", tone: "other" };
    default: return { label: order.paymentMode === "PAY_LATER" ? "On Khata (due)" : "Payment pending", tone: order.paymentMode === "PAY_LATER" ? "credit" : "pending" };
  }
}

export const PAYMENT_TONE_CLASS: Record<PaymentTone, string> = {
  paid: "bg-emerald-100 text-emerald-800",
  credit: "bg-amber-100 text-amber-800",
  pending: "bg-orange-100 text-orange-800",
  failed: "bg-red-100 text-red-700",
  other: "bg-slate-100 text-slate-600",
};

// Totals by payment state (cancelled orders left out).
export function paymentTotals(orders: Array<{ paymentStatus?: string | null; paymentMode?: string | null; status?: string | null; totalPaise?: number | null }>) {
  const totals = { paidPaise: 0, creditPaise: 0, pendingPaise: 0 };
  for (const order of orders) {
    const tone = paymentInfo(order).tone;
    const amount = Number(order.totalPaise) || 0;
    if (tone === "paid") totals.paidPaise += amount;
    else if (tone === "credit") totals.creditPaise += amount;
    else if (tone === "pending") totals.pendingPaise += amount;
  }
  return totals;
}

import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { adminDb } from "@/lib/db/admin";
import type { KhataLedgerEntry, Store } from "@/types/models";

// The logged-in distributor's own Khata: current balance + latest ledger entries.
export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  if (session.role !== "DISTRIBUTOR") return NextResponse.json({ message: "Forbidden" }, { status: 403 });

  try {
    const storeIds = Array.from(new Set([...(session.distributorIds ?? []), ...(session.storeIds ?? [])]));
    const books = await Promise.all(storeIds.map(async (storeId) => {
      const [storeSnap, balanceSnap, ledgerSnap] = await Promise.all([
        adminDb.ref(`stores/${storeId}`).get(),
        adminDb.ref(`khataBalances/${storeId}`).get(),
        adminDb.ref(`khataLedger/${storeId}`).get(),
      ]);
      const store = storeSnap.val() as Store | null;
      if (!store) return null;
      const entries = Object.values((ledgerSnap.val() ?? {}) as Record<string, KhataLedgerEntry>)
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
        .slice(0, 60)
        .map((entry) => ({ id: entry.id, orderId: entry.orderId, type: entry.type, amountPaise: entry.amountPaise, balanceAfterPaise: entry.balanceAfterPaise, createdAt: entry.createdAt }));
      return {
        storeId,
        storeName: store.name,
        balancePaise: Number((balanceSnap.val() as { balancePaise?: unknown } | null)?.balancePaise) || 0,
        entries,
      };
    }));
    return NextResponse.json(books.filter(Boolean));
  } catch (error) {
    console.error("[Khata] Failed to load distributor khata", error);
    return NextResponse.json({ message: "Could not load your Khata. Please try again." }, { status: 500 });
  }
}
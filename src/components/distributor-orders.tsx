"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CaretRightIcon, CircleNotchIcon, PackageIcon, PlusIcon } from "@phosphor-icons/react";
import { invalidateJson } from "@/lib/client/api-cache";
import { buzz, MotionStyles, orderNumber, orderStatus, rupees, SourceTag, timeAgo, type InboxOrder } from "@/components/distributor-shared";

const DONE = ["DELIVERED", "CANCELLED", "REJECTED", "CF_REJECTED"];
type Tab = "active" | "delivered" | "cancelled" | "all";

// Simple "My orders" list for the distributor: one card per order, tap to track.
export function DistributorOrders() {
  const [orders, setOrders] = useState<InboxOrder[] | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Tab>("active");
  const [busy, setBusy] = useState<string | null>(null);
  const [sure, setSure] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/orders/distributor-inbox", { cache: "no-store" });
      const data = await response.json().catch(() => ({ message: "Server did not answer. Please try again." }));
      if (!response.ok) throw new Error(data?.message || "Could not load orders");
      setOrders(data);
      setError("");
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load orders");
    }
  }, []);

  // Accept / cancel an order that is waiting for this distributor (placed by ASM or C&F).
  async function decide(orderId: string, decision: "ACCEPT" | "CANCEL") {
    setBusy(orderId);
    setSure(null);
    try {
      const response = await fetch("/api/orders/distributor-decision", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orderId, decision }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data?.message || "Could not update the order");
      if (decision === "ACCEPT") buzz([40, 60, 40]);
      invalidateJson("/api/orders");
      invalidateJson("/api/dashboard");
      await load();
    } catch (decideError) {
      setError(decideError instanceof Error ? decideError.message : "Could not update the order");
    } finally {
      setBusy(null);
    }
  }

  useEffect(() => { load(); const timer = window.setInterval(load, 30_000); return () => window.clearInterval(timer); }, [load]);

  const list = orders ?? [];
  // Orders waiting for the distributor always come first.
  const active = list.filter((order) => !DONE.includes(order.status)).sort((a, b) => Number(b.status === "PENDING_OTP") - Number(a.status === "PENDING_OTP"));
  const delivered = list.filter((order) => order.status === "DELIVERED");
  const cancelled = list.filter((order) => DONE.includes(order.status) && order.status !== "DELIVERED");
  const shown = tab === "active" ? active : tab === "delivered" ? delivered : tab === "cancelled" ? cancelled : list;
  const tabs: Array<{ id: Tab; label: string; count: number }> = [
    { id: "active", label: "Active", count: active.length },
    { id: "delivered", label: "Delivered", count: delivered.length },
    { id: "cancelled", label: "Cancelled", count: cancelled.length },
    { id: "all", label: "All", count: list.length },
  ];

  return <div className="space-y-5 pb-6">
    <MotionStyles />
    <header className="dx-rise flex items-end justify-between gap-3 px-1">
      <div>
        <h1 className="text-4xl font-black tracking-tight text-slate-900">My orders</h1>
        <p className="mt-1 text-slate-500">Tap an order to track it</p>
      </div>
      <Link href="/storefront/marketplace" className="dx-press flex h-11 shrink-0 items-center gap-1.5 rounded-xl bg-blue-700 px-4 font-bold text-white shadow-sm"><PlusIcon className="h-5 w-5" weight="bold" />New</Link>
    </header>

    <div className="grid grid-cols-4 gap-1 rounded-2xl bg-slate-100 p-1">
      {tabs.map((item) => <button key={item.id} type="button" onClick={() => setTab(item.id)} className={`dx-press flex h-14 flex-col items-center justify-center rounded-xl text-[13px] font-bold leading-tight transition-colors ${tab === item.id ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"}`}>
        <span>{item.label}</span><span className={`text-sm ${tab === item.id ? "text-blue-700" : "text-slate-400"}`}>{orders ? item.count : " "}</span>
      </button>)}
    </div>

    {error && <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}

    {!orders && !error && <div className="space-y-3" aria-label="Loading">
      {[0, 1, 2].map((n) => <div key={n} className="h-24 animate-pulse rounded-3xl bg-slate-200/70" />)}
    </div>}

    {orders && shown.length === 0 && <div className="dx-rise flex flex-col items-center gap-3 rounded-3xl bg-white px-4 py-10 text-center ring-1 ring-slate-200">
      <PackageIcon className="h-12 w-12 text-slate-300" />
      <p className="text-slate-500">{tab === "active" ? "No active orders right now" : tab === "delivered" ? "No delivered orders yet" : tab === "cancelled" ? "No cancelled orders" : "No orders here yet"}</p>
      <Link href="/storefront/marketplace" className="dx-press rounded-xl bg-blue-700 px-5 py-3 font-bold text-white">Buy Products</Link>
    </div>}

    <div className="space-y-3">
      {shown.map((order, index) => {
        const status = orderStatus(order.status, order.pauseReason);
        const units = order.items.reduce((sum, item) => sum + item.quantity, 0);
        const waiting = order.status === "PENDING_OTP";
        return <div key={order.id} className={`dx-rise rounded-3xl bg-white p-4 shadow-sm ring-1 ${waiting ? "ring-2 ring-amber-300" : "ring-slate-200"}`} style={{ animationDelay: `${Math.min(index, 8) * 40}ms` }}>
        <Link href={`/storefront/orders/${order.id}`} className="dx-press flex items-center gap-3">
          <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${status.tone}`}><status.icon className="h-7 w-7" weight="fill" /></span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center justify-between gap-2">
              <span className="truncate text-lg font-bold text-slate-900">{order.title}</span>
              <span className="shrink-0 text-lg font-bold text-slate-900">{rupees(order.totalPaise)}</span>
            </span>
            <span className="mt-0.5 block truncate text-sm text-slate-500">{orderNumber(order.id)} · {units} units · {timeAgo(order.createdAt)}</span>
            <span className="mt-1 flex flex-wrap items-center gap-2"><span className={`text-sm font-bold ${status.text}`}>{status.label}</span><SourceTag role={order.placedBy?.role} name={order.placedBy?.name} /></span>
            {order.pauseReason && <span className="mt-1 block rounded-lg bg-amber-50 px-2 py-1 text-sm font-semibold text-amber-800">Reason: {order.pauseReason}</span>}
          </span>
          <CaretRightIcon className="h-5 w-5 shrink-0 text-slate-300" weight="bold" />
        </Link>
        {waiting && (sure === order.id
          ? <div className="mt-3 grid grid-cols-2 gap-3">
              <button type="button" onClick={() => setSure(null)} className="dx-press h-12 rounded-xl bg-slate-100 font-bold text-slate-700">No</button>
              <button type="button" disabled={busy === order.id} onClick={() => decide(order.id, "CANCEL")} className="dx-press h-12 rounded-xl bg-red-600 font-bold text-white disabled:opacity-60">Yes, cancel</button>
            </div>
          : <div className="mt-3 grid grid-cols-[2fr_3fr] gap-3">
              <button type="button" disabled={busy === order.id} onClick={() => setSure(order.id)} className="dx-press h-12 rounded-xl bg-red-50 font-bold text-red-700 disabled:opacity-60">Cancel Order</button>
              <button type="button" disabled={busy === order.id} onClick={() => decide(order.id, "ACCEPT")} className="dx-press flex h-12 items-center justify-center gap-2 rounded-xl bg-emerald-700 text-lg font-bold text-white shadow-sm disabled:opacity-60">{busy === order.id && <CircleNotchIcon className="h-5 w-5 animate-spin" weight="bold" />}Approve Order</button>
            </div>)}
        </div>;
      })}
    </div>

    {orders && list.length >= 40 && <p className="text-center text-sm text-slate-400">Showing your latest 40 orders</p>}
  </div>;
}
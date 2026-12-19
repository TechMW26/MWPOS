"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CaretRightIcon, PackageIcon, PlusIcon } from "@phosphor-icons/react";
import { MotionStyles, orderNumber, rupees, simpleStatus, timeAgo, type InboxOrder } from "@/components/distributor-shared";

const DONE = ["DELIVERED", "CANCELLED", "REJECTED", "CF_REJECTED"];
type Tab = "active" | "done" | "all";

// Simple "My orders" list for the distributor: one card per order, tap to track.
export function DistributorOrders() {
  const [orders, setOrders] = useState<InboxOrder[] | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Tab>("active");

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/orders/distributor-inbox", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data?.message || "Could not load orders");
      setOrders(data);
      setError("");
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load orders");
    }
  }, []);

  useEffect(() => { load(); const timer = window.setInterval(load, 30_000); return () => window.clearInterval(timer); }, [load]);

  const list = orders ?? [];
  const active = list.filter((order) => !DONE.includes(order.status));
  const done = list.filter((order) => DONE.includes(order.status));
  const shown = tab === "active" ? active : tab === "done" ? done : list;
  const tabs: Array<{ id: Tab; label: string; count: number }> = [
    { id: "active", label: "Active", count: active.length },
    { id: "done", label: "Completed", count: done.length },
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

    <div className="grid grid-cols-3 gap-1 rounded-2xl bg-slate-100 p-1">
      {tabs.map((item) => <button key={item.id} type="button" onClick={() => setTab(item.id)} className={`dx-press h-11 rounded-xl text-sm font-bold transition-colors ${tab === item.id ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"}`}>
        {item.label} <span className={tab === item.id ? "text-blue-700" : "text-slate-400"}>{orders ? item.count : ""}</span>
      </button>)}
    </div>

    {error && <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}

    {!orders && !error && <div className="space-y-3" aria-label="Loading">
      {[0, 1, 2].map((n) => <div key={n} className="h-24 animate-pulse rounded-3xl bg-slate-200/70" />)}
    </div>}

    {orders && shown.length === 0 && <div className="dx-rise flex flex-col items-center gap-3 rounded-3xl bg-white px-4 py-10 text-center ring-1 ring-slate-200">
      <PackageIcon className="h-12 w-12 text-slate-300" />
      <p className="text-slate-500">{tab === "active" ? "No active orders right now" : "No orders here yet"}</p>
      <Link href="/storefront/marketplace" className="dx-press rounded-xl bg-blue-700 px-5 py-3 font-bold text-white">Buy Products</Link>
    </div>}

    <div className="space-y-3">
      {shown.map((order, index) => {
        const status = simpleStatus(order.status);
        const units = order.items.reduce((sum, item) => sum + item.quantity, 0);
        return <Link key={order.id} href={`/storefront/orders/${order.id}`} className="dx-rise dx-press flex items-center gap-3 rounded-3xl bg-white p-4 shadow-sm ring-1 ring-slate-200" style={{ animationDelay: `${Math.min(index, 8) * 40}ms` }}>
          <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${status.tone}`}><status.icon className="h-7 w-7" weight="fill" /></span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center justify-between gap-2">
              <span className="truncate text-lg font-bold text-slate-900">{order.title}</span>
              <span className="shrink-0 text-lg font-bold text-slate-900">{rupees(order.totalPaise)}</span>
            </span>
            <span className="mt-0.5 block truncate text-sm text-slate-500">{orderNumber(order.id)} · {units} units · {timeAgo(order.createdAt)}</span>
            <span className={`mt-1 block text-sm font-bold ${status.text}`}>{status.label}</span>
          </span>
          <CaretRightIcon className="h-5 w-5 shrink-0 text-slate-300" weight="bold" />
        </Link>;
      })}
    </div>

    {orders && list.length >= 40 && <p className="text-center text-sm text-slate-400">Showing your latest 40 orders</p>}
  </div>;
}
"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRightIcon, ArrowUpIcon, ArrowsClockwiseIcon, CheckCircleIcon, CircleNotchIcon, ClipboardTextIcon, ExclamationMarkIcon, PackageIcon, ShoppingBagIcon, XCircleIcon } from "@phosphor-icons/react";
import { invalidateJson } from "@/lib/client/api-cache";
import { MyAsmCard } from "@/components/my-asm-card";
import { buzz, CountUp, MotionStyles, orderNumber, rupees, simpleStatus, SourceTag, timeAgo, type InboxOrder } from "@/components/distributor-shared";

const CLOSED = ["CANCELLED", "REJECTED", "CF_REJECTED"];

export function DistributorHome() {
  const router = useRouter();
  const [orders, setOrders] = useState<InboxOrder[] | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmCancel, setConfirmCancel] = useState<string | null>(null);
  const [done, setDone] = useState<Record<string, "ACCEPT" | "CANCEL">>({});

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

  useEffect(() => {
    load();
    fetch("/api/auth/session", { cache: "no-store" }).then((r) => r.json()).then((d) => setName(d?.user?.displayName || "")).catch(() => {});
    const timer = window.setInterval(load, 30_000);
    const onFocus = () => load();
    window.addEventListener("focus", onFocus);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", onFocus); };
  }, [load]);

  async function decide(orderId: string, decision: "ACCEPT" | "CANCEL") {
    setBusy(orderId);
    setConfirmCancel(null);
    try {
      const response = await fetch("/api/orders/distributor-decision", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId, decision }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data?.message || "Could not update the order");
      invalidateJson("/api/dashboard");
      invalidateJson("/api/orders");
      if (decision === "ACCEPT") buzz([40, 60, 40]);
      setDone((current) => ({ ...current, [orderId]: decision }));
      // Let the person see the result for a moment, then refresh the list.
      window.setTimeout(async () => {
        await load();
        setDone((current) => { const next = { ...current }; delete next[orderId]; return next; });
      }, 1400);
    } catch (decideError) {
      setError(decideError instanceof Error ? decideError.message : "Could not update the order");
    } finally {
      setBusy(null);
    }
  }

  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const list = orders ?? [];
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const lastMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1).getTime();
  const counted = list.filter((order) => !CLOSED.includes(order.status));
  const thisMonthOrders = counted.filter((order) => Date.parse(order.createdAt) >= monthStart);
  const thisMonth = thisMonthOrders.length;
  const lastMonth = counted.filter((order) => { const t = Date.parse(order.createdAt); return t >= lastMonthStart && t < monthStart; }).length;
  const spentThisMonth = thisMonthOrders.filter((order) => order.status !== "PENDING_OTP").reduce((sum, order) => sum + order.totalPaise, 0);
  const incoming = list.filter((order) => order.status === "PENDING_OTP" || done[order.id]);
  const pending = list.filter((order) => order.status !== "PENDING_OTP" && !["DELIVERED", ...CLOSED].includes(order.status)).length;
  const recent = list.filter((order) => order.status !== "PENDING_OTP").slice(0, 5);
  const lastOrder = list.find((order) => order.status !== "PENDING_OTP" && order.items.length > 0);

  return <div className="space-y-6 pb-6">
    <MotionStyles />
    <header className="dx-rise px-1">
      <p className="text-lg text-slate-500">{greeting}</p>
      <h1 className="truncate text-4xl font-black tracking-tight text-slate-900">{name || "Welcome"}</h1>
    </header>

    {error && <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}

    <Link href="/storefront/orders" className="dx-rise dx-press relative block overflow-hidden rounded-[1.75rem] bg-gradient-to-br from-blue-900 via-blue-700 to-blue-500 p-6 text-white shadow-lg shadow-blue-900/20" style={{ animationDelay: "60ms" }}>
      <span className="absolute -bottom-16 -right-10 h-48 w-48 rounded-full bg-white/10" aria-hidden />
      <span className="absolute -top-10 right-16 h-24 w-24 rounded-full bg-white/5" aria-hidden />
      <span className="relative block text-base font-medium text-blue-100">Total Orders This Month</span>
      <span className="relative mt-1 flex items-end justify-between">
        <span className="text-6xl font-black leading-none">{orders ? <CountUp value={thisMonth} /> : "–"}</span>
        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-white text-blue-900"><ArrowRightIcon className="h-6 w-6" weight="bold" /></span>
      </span>
      {orders && <span className="relative mt-4 flex flex-wrap items-center gap-2 text-sm">
        {spentThisMonth > 0 && <span className="rounded-full bg-white/15 px-3 py-1 font-semibold"><CountUp value={spentThisMonth} format={rupees} /> ordered</span>}
        {thisMonth > lastMonth && lastMonth > 0 && <span className="flex items-center gap-1 rounded-full bg-emerald-400/25 px-3 py-1 font-semibold text-emerald-50"><ArrowUpIcon className="h-4 w-4" weight="bold" />{thisMonth - lastMonth} more than last month</span>}
        {thisMonth <= lastMonth && lastMonth > 0 && <span className="rounded-full bg-white/10 px-3 py-1 text-blue-100">Last month: {lastMonth}</span>}
      </span>}
    </Link>

    <section className="dx-rise" style={{ animationDelay: "120ms" }}>
      <h2 className="mb-3 px-1 text-2xl font-bold text-slate-900">Quick Actions</h2>
      <div className="grid grid-cols-2 gap-4">
        <Link href="/storefront/marketplace" className="dx-press flex flex-col items-center gap-3 rounded-3xl border-b-4 border-blue-400 bg-gradient-to-b from-blue-50 to-blue-200 px-3 py-7 text-center shadow-sm">
          <ShoppingBagIcon className="h-10 w-10 text-slate-900" weight="regular" />
          <span className="text-lg font-semibold text-slate-900">Buy Products</span>
        </Link>
        <Link href="/storefront/orders" className="dx-press flex flex-col items-center gap-3 rounded-3xl border-b-4 border-purple-400 bg-gradient-to-b from-purple-50 to-purple-200 px-3 py-7 text-center shadow-sm">
          <ClipboardTextIcon className="h-10 w-10 text-slate-900" weight="regular" />
          <span className="text-lg font-semibold text-slate-900">Track Orders</span>
        </Link>
      </div>
      {lastOrder && <Link href={`/storefront/marketplace?reorder=${encodeURIComponent(lastOrder.id)}`} className="dx-press mt-4 flex items-center gap-3 rounded-3xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700"><ArrowsClockwiseIcon className="h-7 w-7" weight="bold" /></span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-bold text-slate-900">{lastOrder.title}</span>
          <span className="block text-sm text-slate-500">Last order · {rupees(lastOrder.totalPaise)}</span>
        </span>
        <span className="shrink-0 rounded-xl bg-emerald-700 px-3 py-2 text-sm font-bold text-white">Order again</span>
      </Link>}
    </section>

    <MyAsmCard />

    {!orders && !error && <div className="space-y-3" aria-label="Loading">
      <div className="h-32 animate-pulse rounded-3xl bg-slate-200/70" />
      <div className="h-20 animate-pulse rounded-3xl bg-slate-200/70" />
    </div>}

    {incoming.map((order) => {
      const result = done[order.id];
      if (result === "ACCEPT") {
        return <article key={order.id} className="dx-pop flex items-center gap-4 rounded-3xl bg-emerald-600 p-5 text-white shadow-lg shadow-emerald-900/20">
          <CheckCircleIcon className="dx-pop h-12 w-12 shrink-0" weight="fill" style={{ animationDelay: "120ms" }} />
          <span><span className="block text-xl font-bold">Order approved</span><span className="block text-emerald-50">Sent to C&F for packing · {rupees(order.totalPaise)}</span></span>
        </article>;
      }
      if (result === "CANCEL") {
        return <article key={order.id} className="dx-out flex items-center gap-4 rounded-3xl bg-slate-100 p-5 text-slate-600">
          <XCircleIcon className="h-10 w-10 shrink-0" weight="fill" />
          <span className="text-lg font-semibold">Order cancelled</span>
        </article>;
      }
      return <article key={order.id} className="dx-rise rounded-3xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
        <button type="button" onClick={() => router.push(`/storefront/orders/${order.id}`)} className="block w-full text-left">
          <span className="flex items-start justify-between gap-3">
            <span className="min-w-0">
              <span className="block text-xl font-bold text-slate-900">Please approve this order</span>
              <span className="block text-sm text-slate-600">{order.placedBy?.role === "ASM" ? `Your ASM${order.placedBy?.name ? ` ${order.placedBy.name}` : ""} placed it for you` : "Placed for you"}. Check and approve.</span>
              <span className="block truncate text-sm text-slate-500">Order {orderNumber(order.id)} · {timeAgo(order.createdAt)}</span>
              <span className="mt-1.5 block"><SourceTag role={order.placedBy?.role} name={order.placedBy?.name} /></span>
            </span>
            <span className="relative flex shrink-0 items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1 text-xs font-bold tracking-wide text-amber-700">
              <span className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-400 opacity-75" /><span className="relative inline-flex h-2 w-2 rounded-full bg-amber-500" /></span>
              WAITING
            </span>
          </span>
          <span className="mt-3 flex justify-between border-t border-slate-100 pt-3">
            <span><span className="block text-sm text-slate-500">Order quantity</span><span className="block text-xl font-bold text-slate-900">{order.items.reduce((sum, item) => sum + item.quantity, 0)} units</span></span>
            <span className="text-right"><span className="block text-sm text-slate-500">Order price</span><span className="block text-xl font-bold text-slate-900">{rupees(order.totalPaise)}</span></span>
          </span>
        </button>
        {confirmCancel === order.id
          ? <div className="mt-3 grid grid-cols-2 gap-3">
              <button type="button" onClick={() => setConfirmCancel(null)} className="dx-press h-12 rounded-xl bg-slate-100 font-bold text-slate-700">No</button>
              <button type="button" disabled={busy === order.id} onClick={() => decide(order.id, "CANCEL")} className="dx-press h-12 rounded-xl bg-red-600 font-bold text-white disabled:opacity-60">Yes, cancel</button>
            </div>
          : <div className="mt-3 grid grid-cols-[2fr_3fr] gap-3">
              <button type="button" disabled={busy === order.id} onClick={() => setConfirmCancel(order.id)} className="dx-press h-12 rounded-xl bg-red-50 font-bold text-red-700 disabled:opacity-60">Cancel Order</button>
              <button type="button" disabled={busy === order.id} onClick={() => decide(order.id, "ACCEPT")} className="dx-press flex h-12 items-center justify-center gap-2 rounded-xl bg-emerald-700 text-lg font-bold text-white shadow-sm disabled:opacity-60">{busy === order.id && <CircleNotchIcon className="h-5 w-5 animate-spin" weight="bold" />}Approve Order</button>
            </div>}
      </article>;
    })}

    {orders && incoming.length === 0 && <div className="dx-rise flex items-center gap-3 rounded-3xl border-2 border-dashed border-slate-200 bg-white/60 p-4"><span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-600"><CheckCircleIcon className="h-6 w-6" weight="fill" /></span><span><span className="block font-bold text-slate-900">No new orders to accept</span><span className="block text-sm text-slate-500">Orders from your ASM will show here with Accept and Cancel</span></span></div>}

    <Link href="/storefront/orders" className="dx-rise dx-press flex items-center gap-4 rounded-3xl bg-gradient-to-r from-amber-50 via-orange-50 to-orange-100 p-5 shadow-sm" style={{ animationDelay: "180ms" }}>
      <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-amber-200 text-orange-600"><ExclamationMarkIcon className="h-8 w-8" weight="bold" /></span>
      <span><span className="block text-base text-slate-600">Pending orders</span><span className="block text-3xl font-bold text-slate-900">{orders ? <CountUp value={pending} /> : "–"}</span></span>
    </Link>

    <section className="dx-rise" style={{ animationDelay: "240ms" }}>
      <div className="mb-3 flex items-center justify-between px-1">
        <h2 className="text-2xl font-bold text-slate-900">Recent Activity</h2>
        <Link href="/storefront/orders" className="flex items-center gap-1 font-semibold text-blue-700">View All<ArrowRightIcon className="h-5 w-5" weight="bold" /></Link>
      </div>
      {recent.length === 0
        ? <div className="flex flex-col items-center gap-2 rounded-3xl bg-white py-8 text-slate-500 ring-1 ring-slate-200"><PackageIcon className="h-10 w-10 text-slate-300" /><span>No recent activity yet</span></div>
        : <div className="space-y-2">{recent.map((order, index) => {
            const status = simpleStatus(order.status);
            return <Link key={order.id} href={`/storefront/orders/${order.id}`} className="dx-rise dx-press flex items-center gap-3 rounded-2xl bg-white p-3 ring-1 ring-slate-200" style={{ animationDelay: `${280 + index * 50}ms` }}>
              <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${status.tone}`}><status.icon className="h-6 w-6" weight="fill" /></span>
              <span className="min-w-0 flex-1"><span className="block truncate font-semibold text-slate-900">{order.title}</span><span className="block text-sm text-slate-500">{status.label} · {timeAgo(order.createdAt)}</span><span className="mt-1 block"><SourceTag role={order.placedBy?.role} /></span></span>
              <span className="shrink-0 font-bold text-slate-900">{rupees(order.totalPaise)}</span>
            </Link>;
          })}</div>}
    </section>
  </div>;
}
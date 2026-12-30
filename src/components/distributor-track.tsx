"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeftIcon, CaretDownIcon, CheckCircleIcon, CircleNotchIcon, ClipboardTextIcon, HeadsetIcon, PackageIcon, ShoppingBagIcon, TruckIcon, XCircleIcon, type Icon } from "@phosphor-icons/react";
import { invalidateJson } from "@/lib/client/api-cache";
import { Box3D, buzz, MotionStyles, orderNumber, orderStatus, rupees, SourceTag } from "@/components/distributor-shared";

type TimelineEntry = { id: string; from: string | null; to: string; changedAt: string; notes?: string | null; actorName?: string };
type TrackOrder = {
  id: string; status: string; createdAt: string; totalPaise: number; paymentMode: string; notes: string | null; asmId?: string | null;
  pausedAt?: string | null; pauseReason?: string | null; pausedByName?: string | null;
  items?: Record<string, { productName: string; sku: string; quantity: number }>;
  timeline?: TimelineEntry[];
  context?: { distributor?: { name: string }; cf?: { name: string } | null; placedBy?: { name: string; role: string | null } | null };
};

const STEP_TEXT: Record<string, { label: string; icon: Icon }> = {
  DRAFT: { label: "Order created", icon: ShoppingBagIcon },
  PENDING_OTP: { label: "Waiting for your approval", icon: ShoppingBagIcon },
  OTP_VERIFIED: { label: "Approved by you", icon: CheckCircleIcon },
  PENDING_CF_APPROVAL: { label: "Sent to C&F", icon: ShoppingBagIcon },
  CF_APPROVED: { label: "Forwarded to company", icon: ClipboardTextIcon },
  ALLOCATED: { label: "Approved by company", icon: ClipboardTextIcon },
  PICKING: { label: "Being packed", icon: PackageIcon },
  PACKED: { label: "Packed", icon: PackageIcon },
  SHIPPED: { label: "Shipped", icon: TruckIcon },
  DELIVERED: { label: "Delivered", icon: CheckCircleIcon },
  CF_REJECTED: { label: "Rejected by C&F", icon: XCircleIcon },
  CANCELLED: { label: "Cancelled", icon: XCircleIcon },
  REJECTED: { label: "Rejected", icon: XCircleIcon },
};

function progressOf(status: string): number {
  if (status === "DELIVERED") return 1;
  if (status === "SHIPPED") return 0.55;
  if (status === "PACKED") return 0.4;
  if (["CF_APPROVED", "ALLOCATED", "PICKING"].includes(status)) return 0.25;
  if (["CANCELLED", "REJECTED", "CF_REJECTED"].includes(status)) return 0;
  return 0.08;
}

const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }).toUpperCase();

// Screen "Track order": one status, a simple warehouse-to-shop line, and the history.
export function DistributorTrack({ orderId }: { orderId: string }) {
  const [order, setOrder] = useState<TrackOrder | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const support = process.env.NEXT_PUBLIC_SUPPORT_PHONE;
  const [moved, setMoved] = useState(false);

  const load = useCallback(async () => {
    try {
      const response = await fetch(`/api/orders?orderId=${encodeURIComponent(orderId)}`, { cache: "no-store" });
      const data = await response.json().catch(() => ({ message: "Server did not answer. Please try again." }));
      if (!response.ok) throw new Error(data?.message || "Could not load the order");
      setOrder(data);
      setError("");
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load the order");
    }
  }, [orderId]);

  useEffect(() => { load(); const timer = window.setInterval(load, 30_000); return () => window.clearInterval(timer); }, [load]);

  // Once the order has loaded, slide the box from the C&F to where the order is now.
  const loaded = Boolean(order);
  useEffect(() => {
    if (!loaded) return;
    const timer = window.setTimeout(() => setMoved(true), 150);
    return () => window.clearTimeout(timer);
  }, [loaded]);

  async function decide(decision: "ACCEPT" | "CANCEL") {
    setBusy(true);
    try {
      const response = await fetch("/api/orders/distributor-decision", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orderId, decision }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data?.message || "Could not update the order");
      invalidateJson("/api/orders");
      invalidateJson("/api/dashboard");
      setSure(false);
      if (decision === "ACCEPT") buzz([40, 60, 40]);
      await load();
    } catch (decideError) {
      setError(decideError instanceof Error ? decideError.message : "Could not update the order");
    } finally {
      setBusy(false);
    }
  }

  // Orders without an ASM: the distributor confirms delivery (ASM orders are confirmed by the ASM).
  async function confirmDelivery() {
    setBusy(true);
    try {
      const response = await fetch("/api/orders/flow", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orderId, action: "DELIVER" }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data?.message || "Could not confirm delivery");
      buzz([40, 60, 40]);
      invalidateJson("/api/orders");
      await load();
    } catch (deliverError) {
      setError(deliverError instanceof Error ? deliverError.message : "Could not confirm delivery");
    } finally {
      setBusy(false);
    }
  }

  if (!order) {
    if (!error) return <div className="space-y-5" aria-label="Loading order">
      <div className="h-8 w-1/2 animate-pulse rounded-xl bg-slate-200/70" />
      <div className="h-52 animate-pulse rounded-3xl bg-slate-200/70" />
      <div className="h-72 animate-pulse rounded-3xl bg-slate-200/70" />
    </div>;
    return <div className="flex min-h-[55vh] flex-col items-center justify-center gap-3 text-slate-500">
      <p role="alert" className="px-6 text-center text-red-700">{error}</p><button type="button" onClick={() => { setError(""); load(); }} className="dx-press rounded-xl bg-blue-700 px-5 py-3 font-bold text-white">Try again</button><Link href="/storefront/orders" className="font-semibold text-blue-700">Back to orders</Link>
    </div>;
  }

  const pauseReason = order.pausedAt ? order.pauseReason || "Paused" : null;
  const status = orderStatus(order.status, pauseReason);
  const cancelled = ["CANCELLED", "REJECTED", "CF_REJECTED"].includes(order.status);
  const progress = moved ? progressOf(order.status) : 0;
  const delivered = order.status === "DELIVERED";
  const moving = order.status === "SHIPPED";
  const history = [...(order.timeline ?? [])].reverse();
  const items = Object.values(order.items ?? {});

  return <div className="space-y-6 pb-6">
    <MotionStyles />
    <Link href="/storefront/orders" className="flex items-center gap-2 px-1 font-semibold text-blue-700"><ArrowLeftIcon className="h-5 w-5" weight="bold" />All orders</Link>
    <header className="flex items-baseline justify-between gap-3 px-1">
      <h1 className="whitespace-nowrap text-3xl font-black tracking-tight text-slate-900">Track order</h1>
      <p className="shrink-0 text-slate-500">Order ID <span className="font-bold text-slate-900">{orderNumber(order.id)}</span></p>
    </header>

    {error && <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}

    <section className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
      <div className="grid grid-cols-2 divide-x divide-slate-200">
        <div className="pr-4"><p className="text-slate-500">Status</p><p key={status.label} className={`dx-pop mt-1 flex items-center gap-2 text-2xl font-black ${status.text}`}>{moving && <span className="relative flex h-2.5 w-2.5"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-blue-400 opacity-75" /><span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-blue-600" /></span>}{status.label}</p></div>
        <div className="pl-4"><p className="text-slate-500">Ordered on</p><p className="mt-1 text-2xl font-black text-slate-900">{day(order.createdAt)}</p></div>
      </div>
      {pauseReason && <div className="mt-4 rounded-2xl border-2 border-amber-300 bg-amber-50 p-3">
        <p className="font-bold text-amber-900">Your order is paused by C&amp;F</p>
        <p className="mt-0.5 text-sm font-semibold text-amber-800">Reason: {pauseReason}</p>
        <p className="mt-1 text-xs text-amber-700">Please sort this out with your C&amp;F or ASM. The order moves ahead once they resume it.</p>
      </div>}
      {order.context?.placedBy?.role && <div className="mt-4 flex items-center gap-2 border-t border-slate-100 pt-3 text-sm text-slate-500">Order source <SourceTag role={order.context.placedBy.role} name={order.context.placedBy.name} /></div>}
      {!cancelled && <div className="mt-8 px-3">
        <div className="relative h-16">
          <span className="absolute -translate-x-1/2 transition-[left] duration-[1400ms] ease-out" style={{ left: `${progress * 100}%`, top: 0 }} aria-hidden>
            <span className={`relative block ${moving ? "dx-bob" : ""}`}>
              <Box3D className="h-12 w-12" />
              {delivered && <CheckCircleIcon className="dx-pop absolute -right-2 -top-1 h-6 w-6 rounded-full bg-white text-emerald-600" weight="fill" style={{ animationDelay: "1.4s" }} />}
            </span>
          </span>
          <span className="absolute bottom-2 left-0 right-0 h-1.5 rounded-full bg-slate-200" />
          <span className="absolute bottom-2 left-0 h-1.5 rounded-full bg-blue-600 transition-[width] duration-[1400ms] ease-out" style={{ width: `${progress * 100}%` }} />
          <span className="absolute bottom-0 left-0 h-5 w-5 -translate-x-1/2 rounded-full border-[3px] border-blue-600 bg-white" />
          <span className="absolute bottom-0 h-5 w-5 -translate-x-1/2 rounded-full border-[3px] border-blue-600 bg-blue-600 ring-4 ring-blue-100 transition-[left] duration-[1400ms] ease-out" style={{ left: `${progress * 100}%` }} />
          <span className={`absolute bottom-0 right-0 h-5 w-5 translate-x-1/2 rounded-full border-[3px] ${progress >= 1 ? "border-blue-600 bg-blue-600" : "border-slate-300 bg-white"} transition-colors delay-1000`} />
        </div>
        <div className="mt-2 flex justify-between gap-3 text-sm font-medium text-slate-600">
          <span className="truncate">{order.context?.cf?.name || "Warehouse"}</span>
          <span className="truncate text-right">{order.context?.distributor?.name || "Your shop"}</span>
        </div>
      </div>}
    </section>

    {order.status === "SHIPPED" && !order.asmId && <button type="button" disabled={busy} onClick={confirmDelivery} className="dx-press flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-emerald-700 text-lg font-bold text-white shadow-sm disabled:opacity-60">{busy && <CircleNotchIcon className="h-5 w-5 animate-spin" weight="bold" />}Goods received</button>}

    {order.status === "PENDING_OTP" && <div className="grid grid-cols-[2fr_3fr] gap-3">
      <button type="button" disabled={busy} onClick={() => (sure ? decide("CANCEL") : setSure(true))} className={`dx-press h-12 rounded-xl font-bold disabled:opacity-60 ${sure ? "bg-red-600 text-white" : "bg-red-50 text-red-700"}`}>{sure ? "Yes, cancel" : "Cancel Order"}</button>
      <button type="button" disabled={busy} onClick={() => decide("ACCEPT")} className="dx-press flex h-12 items-center justify-center gap-2 rounded-xl bg-emerald-700 text-lg font-bold text-white disabled:opacity-60">{busy && <CircleNotchIcon className="h-5 w-5 animate-spin" weight="bold" />}Approve Order</button>
    </div>}

    <section>
      <h2 className="mb-3 px-1 text-2xl font-bold text-slate-900">Tracking history</h2>
      <ol className="rounded-3xl bg-white px-4 py-2 shadow-sm ring-1 ring-slate-200">
        {history.map((entry, index) => {
          const step = STEP_TEXT[entry.to] ?? { label: entry.to, icon: ClipboardTextIcon };
          const label = step.label;
          const latest = index === 0;
          const expanded = open === entry.id;
          return <li key={entry.id} className="relative flex gap-4 py-3">
            {index < history.length - 1 && <span className="absolute left-7 top-[4.25rem] h-[calc(100%-3.5rem)] w-0.5 bg-slate-200" aria-hidden />}
            <span className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-full ${latest ? "bg-blue-600 text-white" : "bg-slate-100 text-slate-500"}`}><step.icon className="h-7 w-7" /></span>
            <button type="button" onClick={() => setOpen(expanded ? null : entry.id)} className="min-w-0 flex-1 border-b border-slate-100 pb-3 text-left last:border-0" aria-expanded={expanded}>
              <span className="flex items-center gap-2">
                <span className={`min-w-0 flex-1 text-lg font-semibold ${latest ? "text-blue-700" : "text-slate-900"}`}>{label}</span>
                <span className="shrink-0 text-right"><span className="block font-semibold text-blue-700">{day(entry.changedAt)}</span><span className="block text-sm text-slate-500">{clock(entry.changedAt)}</span></span>
                <CaretDownIcon className={`h-5 w-5 shrink-0 text-slate-400 transition-transform ${expanded ? "rotate-180" : ""}`} />
              </span>
              {expanded && <span className="mt-2 block text-sm text-slate-600">{entry.notes || "No extra details"}{entry.actorName ? ` · by ${entry.actorName}` : ""}</span>}
            </button>
          </li>;
        })}
        {history.length === 0 && <li className="py-6 text-center text-slate-500">No updates yet</li>}
      </ol>
    </section>

    <section className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
      <h2 className="text-lg font-bold text-slate-900">Items</h2>
      <ul className="mt-2 divide-y divide-slate-100">{items.map((item, index) => <li key={`${item.sku}-${index}`} className="flex justify-between gap-3 py-2"><span className="truncate text-slate-800">{item.productName}</span><span className="shrink-0 font-semibold text-slate-900">{item.quantity} pcs</span></li>)}</ul>
      <div className="mt-2 flex justify-between border-t border-slate-200 pt-3 font-bold text-slate-900"><span>Total · {order.paymentMode === "PAY_LATER" ? "Khata" : "Paid upfront"}</span><span>{rupees(order.totalPaise)}</span></div>
    </section>

    {support && <a href={`tel:${support}`} className="flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-blue-700 text-lg font-bold text-white shadow-sm"><HeadsetIcon className="h-6 w-6" />Contact support</a>}
  </div>;
}
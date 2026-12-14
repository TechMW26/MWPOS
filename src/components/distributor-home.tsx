"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CheckIcon, CircleNotchIcon, PackageIcon, StorefrontIcon, XIcon } from "@phosphor-icons/react";
import { formatCurrency } from "@/lib/utils";
import { invalidateJson } from "@/lib/client/api-cache";

type InboxOrder = {
  id: string;
  status: string;
  totalPaise: number;
  createdAt: string;
  paymentMode: string;
  title: string;
  imageUrl: string | null;
  asmName: string | null;
  items: Array<{ name: string; sku: string; quantity: number }>;
};

// Internal statuses -> 4 simple steps the distributor understands.
const STEPS = ["Accepted", "Approved", "On the way", "Delivered"];
const STEP_OF: Record<string, number> = {
  OTP_VERIFIED: 0, PENDING_CF_APPROVAL: 0, DRAFT: 0,
  CF_APPROVED: 1, ALLOCATED: 1, PICKING: 1, PACKED: 1,
  SHIPPED: 2, DELIVERED: 3,
};
const isCancelled = (status: string) => ["CANCELLED", "REJECTED", "CF_REJECTED"].includes(status);

export function DistributorHome() {
  const [orders, setOrders] = useState<InboxOrder[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmCancel, setConfirmCancel] = useState<string | null>(null);
  const [open, setOpen] = useState<InboxOrder | null>(null);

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

  useEffect(() => {
    load();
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
      setOpen(null);
      await load();
    } catch (decideError) {
      setError(decideError instanceof Error ? decideError.message : "Could not update the order");
    } finally {
      setBusy(null);
    }
  }

  if (!orders && !error) {
    return <div className="flex min-h-[55vh] items-center justify-center text-slate-500"><CircleNotchIcon className="mr-2 h-5 w-5 animate-spin" weight="bold" />Loading orders</div>;
  }

  const list = orders ?? [];
  const waiting = list.filter((order) => order.status === "PENDING_OTP");
  const active = list.filter((order) => order.status !== "PENDING_OTP" && order.status !== "DELIVERED" && !isCancelled(order.status));
  const done = list.filter((order) => order.status === "DELIVERED" || isCancelled(order.status)).slice(0, 5);

  return <div className="space-y-6 pb-4">
    <header className="px-1">
      <p className="text-sm text-slate-500">{waiting.length ? `${waiting.length} new order${waiting.length > 1 ? "s" : ""} need your answer` : "No new orders right now"}</p>
    </header>

    {error && <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}

    {waiting.length > 0 && <section className="space-y-3">
      {waiting.map((order) => <article key={order.id} className="rounded-3xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
        <button type="button" onClick={() => setOpen(order)} className="flex w-full items-center gap-4 text-left">
          <OrderImage order={order} size="h-20 w-20" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-lg font-bold text-slate-900">{order.title}</span>
            <span className="mt-0.5 block text-base font-semibold text-slate-700">{formatCurrency(order.totalPaise)}</span>
            {order.asmName && <span className="block truncate text-sm text-slate-500">From {order.asmName}</span>}
          </span>
        </button>
        {confirmCancel === order.id
          ? <div className="mt-4 grid grid-cols-2 gap-3">
              <button type="button" onClick={() => setConfirmCancel(null)} className="h-14 rounded-2xl bg-slate-100 text-base font-bold text-slate-700">Keep order</button>
              <button type="button" disabled={busy === order.id} onClick={() => decide(order.id, "CANCEL")} className="h-14 rounded-2xl bg-red-600 text-base font-bold text-white disabled:opacity-60">Yes, cancel</button>
            </div>
          : <div className="mt-4 grid grid-cols-2 gap-3">
              <button type="button" disabled={busy === order.id} onClick={() => setConfirmCancel(order.id)} className="flex h-14 items-center justify-center gap-2 rounded-2xl border-2 border-red-200 text-base font-bold text-red-600 disabled:opacity-60"><XIcon className="h-5 w-5" weight="bold" />Cancel</button>
              <button type="button" disabled={busy === order.id} onClick={() => decide(order.id, "ACCEPT")} className="flex h-14 items-center justify-center gap-2 rounded-2xl bg-emerald-600 text-base font-bold text-white disabled:opacity-60">{busy === order.id ? <CircleNotchIcon className="h-5 w-5 animate-spin" weight="bold" /> : <CheckIcon className="h-5 w-5" weight="bold" />}Accept</button>
            </div>}
      </article>)}
    </section>}

    {waiting.length === 0 && <Link href="/storefront/marketplace" className="flex items-center gap-4 rounded-3xl bg-blue-600 p-5 text-white shadow-sm">
      <StorefrontIcon className="h-8 w-8 shrink-0" weight="bold" />
      <span><span className="block text-lg font-bold">Order products</span><span className="block text-sm text-blue-100">Open the market and add to cart</span></span>
    </Link>}

    {active.length > 0 && <section>
      <h2 className="mb-2 px-1 text-base font-bold text-slate-900">Your orders</h2>
      <div className="space-y-2">{active.map((order) => <OrderRow key={order.id} order={order} onOpen={setOpen} />)}</div>
    </section>}

    {done.length > 0 && <section>
      <h2 className="mb-2 px-1 text-base font-bold text-slate-900">Finished</h2>
      <div className="space-y-2">{done.map((order) => <OrderRow key={order.id} order={order} onOpen={setOpen} />)}</div>
    </section>}

    <OrderCurtain order={open} onClose={() => setOpen(null)} busy={open ? busy === open.id : false} onDecide={decide} />
  </div>;
}

function OrderImage({ order, size }: { order: InboxOrder; size: string }) {
  const [broken, setBroken] = useState(false);
  if (order.imageUrl && !broken) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={order.imageUrl} alt="" onError={() => setBroken(true)} className={`${size} shrink-0 rounded-2xl bg-slate-100 object-cover`} />;
  }
  return <span className={`${size} flex shrink-0 items-center justify-center rounded-2xl bg-slate-100 text-slate-400`}><PackageIcon className="h-8 w-8" weight="regular" /></span>;
}

function OrderRow({ order, onOpen }: { order: InboxOrder; onOpen: (order: InboxOrder) => void }) {
  return <button type="button" onClick={() => onOpen(order)} className="flex w-full items-center gap-3 rounded-2xl bg-white p-3 text-left ring-1 ring-slate-200">
    <OrderImage order={order} size="h-12 w-12" />
    <span className="min-w-0 flex-1">
      <span className="block truncate font-semibold text-slate-900">{order.title}</span>
      <Lifecycle status={order.status} compact />
    </span>
    <span className="shrink-0 text-sm font-bold text-slate-700">{formatCurrency(order.totalPaise)}</span>
  </button>;
}

function Lifecycle({ status, compact = false }: { status: string; compact?: boolean }) {
  if (isCancelled(status)) return <span className="mt-1 inline-block rounded-full bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-700">{status === "CF_REJECTED" ? "Rejected by C&F" : "Cancelled"}</span>;
  if (status === "PENDING_OTP") return <span className="mt-1 inline-block rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-700">Waiting for you</span>;
  const current = STEP_OF[status] ?? 0;
  if (compact) {
    return <span className="mt-1.5 block">
      <span className="flex gap-1">{STEPS.map((step, index) => <span key={step} className={`h-1.5 flex-1 rounded-full ${index <= current ? "bg-emerald-500" : "bg-slate-200"}`} />)}</span>
      <span className="mt-1 block text-xs font-medium text-slate-500">{STEPS[current]}</span>
    </span>;
  }
  return <ol className="space-y-0">
    {STEPS.map((step, index) => <li key={step} className="flex items-start gap-3">
      <span className="flex flex-col items-center">
        <span className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${index <= current ? "bg-emerald-600 text-white" : "bg-slate-200 text-slate-500"}`}>{index < current || current === 3 ? <CheckIcon className="h-4 w-4" weight="bold" /> : index + 1}</span>
        {index < STEPS.length - 1 && <span className={`h-6 w-0.5 ${index < current ? "bg-emerald-600" : "bg-slate-200"}`} />}
      </span>
      <span className={`pt-1 text-sm ${index === current ? "font-bold text-slate-900" : "text-slate-500"}`}>{step}</span>
    </li>)}
  </ol>;
}

// "Curtain": a bottom sheet that slides up over the home screen. Tap outside, press Esc or swipe down to close.
function OrderCurtain({ order, onClose, onDecide, busy }: { order: InboxOrder | null; onClose: () => void; onDecide: (id: string, decision: "ACCEPT" | "CANCEL") => void; busy: boolean }) {
  const [visible, setVisible] = useState(false);
  const [sure, setSure] = useState(false);
  const startY = useRef<number | null>(null);

  useEffect(() => {
    setSure(false);
    if (!order) { setVisible(false); return; }
    const frame = requestAnimationFrame(() => setVisible(true));
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => { cancelAnimationFrame(frame); window.removeEventListener("keydown", onKey); };
  }, [order, onClose]);

  if (!order) return null;
  return <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={order.title}>
    <button type="button" aria-label="Close" onClick={onClose} className={`absolute inset-0 bg-slate-900/40 transition-opacity duration-300 ${visible ? "opacity-100" : "opacity-0"}`} />
    <div
      onTouchStart={(event) => { startY.current = event.touches[0]?.clientY ?? null; }}
      onTouchEnd={(event) => { const endY = event.changedTouches[0]?.clientY; if (startY.current !== null && endY !== undefined && endY - startY.current > 80) onClose(); startY.current = null; }}
      className={`absolute inset-x-0 bottom-0 mx-auto max-h-[85dvh] max-w-lg overflow-y-auto rounded-t-[2rem] bg-white px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 shadow-2xl transition-transform duration-300 ease-out ${visible ? "translate-y-0" : "translate-y-full"}`}
    >
      <div className="mx-auto mb-4 h-1.5 w-12 rounded-full bg-slate-300" />
      <div className="flex items-center gap-4">
        <OrderImage order={order} size="h-16 w-16" />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-lg font-bold text-slate-900">{order.title}</h2>
          <p className="text-base font-semibold text-slate-700">{formatCurrency(order.totalPaise)} · {order.paymentMode === "PAY_LATER" ? "Khata" : "Paid upfront"}</p>
        </div>
      </div>

      <div className="mt-5"><Lifecycle status={order.status} /></div>

      <h3 className="mt-5 text-sm font-bold text-slate-900">Items</h3>
      <ul className="mt-2 divide-y rounded-2xl ring-1 ring-slate-200">
        {order.items.map((item, index) => <li key={`${item.sku}-${index}`} className="flex items-center justify-between px-4 py-3 text-sm"><span className="min-w-0 truncate text-slate-800">{item.name}</span><span className="ml-3 shrink-0 font-semibold text-slate-900">x {item.quantity}</span></li>)}
      </ul>

      {order.status === "PENDING_OTP" && <div className="mt-5 grid grid-cols-2 gap-3">
        <button type="button" disabled={busy} onClick={() => (sure ? onDecide(order.id, "CANCEL") : setSure(true))} className={`h-14 rounded-2xl text-base font-bold disabled:opacity-60 ${sure ? "bg-red-600 text-white" : "border-2 border-red-200 text-red-600"}`}>{sure ? "Tap again to cancel" : "Cancel order"}</button>
        <button type="button" disabled={busy} onClick={() => onDecide(order.id, "ACCEPT")} className="h-14 rounded-2xl bg-emerald-600 text-base font-bold text-white disabled:opacity-60">Accept</button>
      </div>}

      <Link href={`/storefront/orders/${order.id}`} className="mt-4 block py-2 text-center text-sm font-semibold text-blue-700">See full details</Link>
    </div>
  </div>;
}
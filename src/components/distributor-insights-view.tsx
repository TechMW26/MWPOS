"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeftIcon, ArrowsClockwiseIcon, CaretDownIcon, CheckCircleIcon, ClockIcon, CurrencyInrIcon,
  HourglassMediumIcon, MapPinIcon, PackageIcon, PhoneIcon, ReceiptIcon, ShoppingCartIcon, TruckIcon, WalletIcon, XCircleIcon, type Icon,
} from "@phosphor-icons/react";
import { Box3D, CountUp, MotionStyles, orderNumber, rupees, timeAgo } from "@/components/distributor-shared";
import type { DistributorInsights, InsightOrder, InsightStage } from "@/lib/services/distributor-insights";
import { PAYMENT_TONE_CLASS } from "@/lib/orders/payment-labels";

const STAGES: Array<{ key: InsightStage; label: string; icon: Icon; chip: string; dot: string }> = [
  { key: "APPROVAL", label: "Approval", icon: HourglassMediumIcon, chip: "bg-amber-50 text-amber-700 ring-amber-200", dot: "bg-amber-500" },
  { key: "CF", label: "With C&F", icon: ClockIcon, chip: "bg-orange-50 text-orange-700 ring-orange-200", dot: "bg-orange-500" },
  { key: "PACKING", label: "Packing", icon: PackageIcon, chip: "bg-indigo-50 text-indigo-700 ring-indigo-200", dot: "bg-indigo-500" },
  { key: "DISPATCHED", label: "Dispatched", icon: TruckIcon, chip: "bg-blue-50 text-blue-700 ring-blue-200", dot: "bg-blue-500" },
  { key: "DELIVERED", label: "Delivered", icon: CheckCircleIcon, chip: "bg-emerald-50 text-emerald-700 ring-emerald-200", dot: "bg-emerald-500" },
  { key: "CANCELLED", label: "Cancelled", icon: XCircleIcon, chip: "bg-red-50 text-red-700 ring-red-200", dot: "bg-red-500" },
];
const stageInfo = (stage: InsightStage) => STAGES.find((item) => item.key === stage) ?? STAGES[0]!;

function statusText(order: InsightOrder): string {
  if (order.pauseReason && order.stage === "CF") return `Paused by C&F: ${order.pauseReason}`;
  switch (order.status) {
    case "PENDING_OTP": return "Waiting for distributor approval";
    case "PENDING_CF_APPROVAL": case "OTP_VERIFIED": return "Waiting for C&F";
    case "CF_APPROVED": case "ALLOCATED": case "PICKING": return "Company is packing";
    case "PACKED": return "Packed, ready to dispatch";
    case "SHIPPED": return "Dispatched, on the way";
    case "DELIVERED": return "Delivered";
    case "CF_REJECTED": return "Rejected by C&F";
    default: return order.stage === "CANCELLED" ? "Cancelled" : order.status;
  }
}

function day(iso: string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}

function sizeText(boxes: number, loose: number): string {
  const parts = [boxes ? `${boxes} box${boxes === 1 ? "" : "es"}` : "", loose ? `${loose} pcs` : ""].filter(Boolean);
  return parts.join(" + ") || "0 boxes";
}

function sourceText(order: InsightOrder): { label: string; tone: string } {
  if (order.source.role === "DISTRIBUTOR") return { label: "Self order", tone: "bg-sky-100 text-sky-800" };
  if (order.source.role === "ASM") return { label: `By ASM${order.source.name ? ` \u00B7 ${order.source.name}` : ""}`, tone: "bg-violet-100 text-violet-800" };
  if (order.source.role === "C_AND_F") return { label: "By C&F", tone: "bg-teal-100 text-teal-800" };
  return { label: "Other", tone: "bg-slate-100 text-slate-600" };
}

// Placed > Approved > Packed > Dispatched > Delivered, with the date under each done step.
function Tracker({ order }: { order: InsightOrder }) {
  if (order.stage === "CANCELLED") {
    return <p className="mt-3 flex items-center gap-2 rounded-2xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-700"><XCircleIcon className="h-5 w-5" weight="fill" />{statusText(order)}{order.times.cancelledAt ? ` \u00B7 ${day(order.times.cancelledAt)}` : ""}</p>;
  }
  const self = order.source.role === "DISTRIBUTOR";
  const steps = [
    { label: "Placed", at: order.createdAt, done: true },
    { label: "Approved", at: self ? order.createdAt : order.times.approvedAt, done: self || ["CF", "PACKING", "DISPATCHED", "DELIVERED"].includes(order.stage) },
    { label: "Packed", at: order.times.packedAt ?? order.times.forwardedAt, done: ["DISPATCHED", "DELIVERED"].includes(order.stage) || order.status === "PACKED" },
    { label: "Dispatched", at: order.times.shippedAt, done: ["DISPATCHED", "DELIVERED"].includes(order.stage) },
    { label: "Delivered", at: order.times.deliveredAt, done: order.stage === "DELIVERED" },
  ];
  const current = steps.findIndex((step) => !step.done);
  return <ol className="mt-4 grid grid-cols-5">
    {steps.map((step, index) => <li key={step.label} className="relative flex flex-col items-center text-center">
      {index > 0 && <span className={`absolute right-1/2 top-[11px] h-1 w-full -translate-y-1/2 rounded-full ${step.done ? "bg-emerald-500" : "bg-slate-200"}`} />}
      <span className={`relative z-10 flex h-6 w-6 items-center justify-center rounded-full ring-4 ring-white ${step.done ? "bg-emerald-500 text-white" : index === current ? "bg-amber-400 text-white" : "bg-slate-200 text-slate-400"}`}>
        {step.done ? <CheckCircleIcon className="h-4 w-4" weight="bold" /> : <span className={`h-2 w-2 rounded-full ${index === current ? "animate-pulse bg-white" : "bg-slate-400"}`} />}
      </span>
      <span className={`mt-1 text-[11px] font-bold ${step.done ? "text-slate-800" : index === current ? "text-amber-700" : "text-slate-400"}`}>{step.label}</span>
      <span className="text-[10px] leading-tight text-slate-500">{step.done && step.at ? new Date(step.at).toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : index === current ? "Now" : ""}</span>
    </li>)}
  </ol>;
}

function OrderCard({ order, open, onToggle, highlight }: { order: InsightOrder; open: boolean; onToggle: () => void; highlight: boolean }) {
  const info = stageInfo(order.stage);
  const StageIcon = info.icon;
  const source = sourceText(order);
  return <article id={`order-${order.id}`} className={`dx-rise rounded-3xl bg-white p-4 shadow-sm ring-1 transition ${highlight ? "ring-2 ring-blue-500 shadow-blue-200" : "ring-slate-200"}`}>
    <button type="button" onClick={onToggle} className="w-full text-left" aria-expanded={open}>
      <div className="flex items-start gap-3">
        <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ring-1 ${info.chip}`}><StageIcon className="h-7 w-7" weight="duotone" /></span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="font-mono text-sm font-bold text-slate-900">{orderNumber(order.id)}</span>
            {highlight && <span className="rounded-full bg-blue-600 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">New</span>}
          </span>
          <span className={`mt-1 inline-flex max-w-full truncate rounded-full px-2.5 py-0.5 text-xs font-bold ${source.tone}`}>{source.label}</span>
          <span className="mt-1 block text-xs text-slate-500">{day(order.createdAt)}{" \u00B7 "}{timeAgo(order.createdAt)}</span>
        </span>
        <span className="shrink-0 text-right">
          <span className="block text-lg font-extrabold text-slate-900">{rupees(order.totalPaise)}</span>
          <span className="block text-sm font-semibold text-slate-600">{sizeText(order.boxes, order.loose)}</span>
          {order.payment && <span className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[11px] font-bold ${PAYMENT_TONE_CLASS[order.payment.tone]}`}>{order.payment.label}</span>}
        </span>
      </div>
      <p className={`mt-3 text-sm font-bold ${info.chip.split(" ").find((c) => c.startsWith("text-"))}`}>{statusText(order)}</p>
      <Tracker order={order} />
      <span className="mt-3 flex items-center justify-center gap-1 text-xs font-semibold text-slate-500">
        {open ? "Hide items" : `See ${order.items.length} item${order.items.length === 1 ? "" : "s"}`}
        <CaretDownIcon className={`h-4 w-4 transition ${open ? "rotate-180" : ""}`} weight="bold" />
      </span>
    </button>
    {open && <ul className="mt-3 divide-y divide-slate-100 rounded-2xl bg-slate-50 px-3">
      {order.items.map((item, index) => <li key={`${item.sku}-${index}`} className="flex items-center gap-3 py-2.5">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-slate-900">{item.name}</span>
          <span className="block text-xs text-slate-500">{item.sku}{" \u00B7 "}{item.pieces} pcs</span>
        </span>
        <span className="shrink-0 text-right">
          <span className="block text-sm font-bold text-slate-800">{sizeText(item.boxes, item.loose)}</span>
          <span className="block text-xs text-slate-500">{rupees(item.totalPaise)}</span>
        </span>
      </li>)}
    </ul>}
  </article>;
}

export function DistributorInsightsView({ storeId, focusOrderId, backHref }: { storeId: string; focusOrderId?: string | null; backHref: string }) {
  const [data, setData] = useState<DistributorInsights | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<InsightStage | "ALL" | "ACTIVE">("ALL");
  const [openId, setOpenId] = useState<string | null>(focusOrderId ?? null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`/api/asm/distributors/${encodeURIComponent(storeId)}`, { cache: "no-store" });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload) throw new Error(payload?.message || "Could not load this distributor. Please try again.");
      setData(payload as DistributorInsights);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load this distributor.");
    } finally {
      setLoading(false);
    }
  }, [storeId]);

  useEffect(() => { load(); }, [load]);

  // Opened from a notification: scroll to that order once it is on screen.
  useEffect(() => {
    if (!data || !focusOrderId) return;
    const timer = window.setTimeout(() => document.getElementById(`order-${focusOrderId}`)?.scrollIntoView({ behavior: "smooth", block: "center" }), 350);
    return () => window.clearTimeout(timer);
  }, [data, focusOrderId]);

  const shown = useMemo(() => {
    if (!data) return [];
    if (filter === "ALL") return data.orders;
    if (filter === "ACTIVE") return data.orders.filter((order) => !["DELIVERED", "CANCELLED"].includes(order.stage));
    return data.orders.filter((order) => order.stage === filter);
  }, [data, filter]);

  if (loading && !data) {
    return <div className="space-y-3 p-1" aria-label="Loading">
      <div className="h-44 animate-pulse rounded-3xl bg-slate-200/70" />
      <div className="grid grid-cols-2 gap-3">{[0, 1, 2, 3].map((n) => <div key={n} className="h-24 animate-pulse rounded-3xl bg-slate-200/70" />)}</div>
      <div className="h-40 animate-pulse rounded-3xl bg-slate-200/70" />
    </div>;
  }

  if (error && !data) {
    return <div className="rounded-3xl bg-white p-6 text-center shadow-sm ring-1 ring-slate-200">
      <XCircleIcon className="mx-auto h-12 w-12 text-red-500" weight="duotone" />
      <p className="mt-2 font-bold text-slate-900">{error}</p>
      <div className="mt-4 flex justify-center gap-2">
        <Link href={backHref} className="dx-press rounded-xl bg-slate-100 px-4 py-2 text-sm font-bold text-slate-700">Back</Link>
        <button type="button" onClick={load} className="dx-press rounded-xl bg-blue-600 px-4 py-2 text-sm font-bold text-white">Try again</button>
      </div>
    </div>;
  }
  if (!data) return null;

  const { store, summary } = data;
  const active = summary.stageCounts.APPROVAL + summary.stageCounts.CF + summary.stageCounts.PACKING + summary.stageCounts.DISPATCHED;

  return <div className="space-y-4 pb-6">
    <MotionStyles />
    <div className="flex items-center justify-between">
      <Link href={backHref} className="dx-press flex items-center gap-1 rounded-full bg-white px-3 py-2 text-sm font-bold text-slate-700 shadow-sm ring-1 ring-slate-200"><ArrowLeftIcon className="h-4 w-4" weight="bold" />Distributors</Link>
      <button type="button" onClick={load} disabled={loading} className="dx-press flex items-center gap-1 rounded-full bg-white px-3 py-2 text-sm font-bold text-slate-700 shadow-sm ring-1 ring-slate-200 disabled:opacity-60"><ArrowsClockwiseIcon className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} weight="bold" />Refresh</button>
    </div>

    <section className="dx-rise relative overflow-hidden rounded-3xl bg-gradient-to-br from-blue-700 via-blue-800 to-indigo-900 p-5 text-white shadow-lg shadow-blue-900/20">
      <span className="pointer-events-none absolute -right-6 -top-6 opacity-20"><Box3D className="h-36 w-36" /></span>
      <div className="relative">
        {store.code && <span className="inline-block rounded-full bg-white/15 px-3 py-1 text-xs font-bold tracking-wider">{store.code}</span>}
        <h1 className="mt-2 text-2xl font-extrabold leading-tight">{store.name}</h1>
        {(store.city || store.state) && <p className="mt-1 flex items-center gap-1 text-sm text-blue-100"><MapPinIcon className="h-4 w-4" weight="fill" />{[store.city, store.state].filter(Boolean).join(", ")}</p>}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {store.phone && <a href={`tel:${store.phone}`} className="dx-press flex items-center gap-1.5 rounded-xl bg-white px-3 py-2 text-sm font-bold text-blue-900"><PhoneIcon className="h-4 w-4" weight="fill" />Call</a>}
          <span className="flex items-center gap-1.5 rounded-xl bg-white/15 px-3 py-2 text-sm font-semibold"><WalletIcon className="h-4 w-4" weight="fill" />Khata due {rupees(data.khataDuePaise)}</span>
        </div>
        {summary.lastOrderAt && <p className="mt-3 text-xs text-blue-200">Last order {timeAgo(summary.lastOrderAt)}</p>}
      </div>
    </section>

    <section className="grid grid-cols-2 gap-3">
      {[
        { label: "Total orders", value: summary.totalOrders, format: (n: number) => String(n), icon: ReceiptIcon, tone: "from-sky-50 to-sky-100 text-sky-700" },
        { label: "Running now", value: active, format: (n: number) => String(n), icon: ShoppingCartIcon, tone: "from-amber-50 to-amber-100 text-amber-700" },
        { label: "Total value", value: summary.totalPaise, format: rupees, icon: CurrencyInrIcon, tone: "from-emerald-50 to-emerald-100 text-emerald-700" },
        { label: "Total boxes", value: summary.totalBoxes, format: (n: number) => n.toLocaleString("en-IN"), icon: PackageIcon, tone: "from-violet-50 to-violet-100 text-violet-700" },
      ].map((tile, index) => {
        const TileIcon = tile.icon;
        return <div key={tile.label} className={`dx-rise rounded-3xl bg-gradient-to-br p-4 shadow-sm ring-1 ring-slate-200/60 ${tile.tone}`} style={{ animationDelay: `${60 + index * 50}ms` }}>
          <TileIcon className="h-6 w-6" weight="duotone" />
          <p className="mt-2 text-2xl font-extrabold text-slate-900"><CountUp value={tile.value} format={tile.format} /></p>
          <p className="text-xs font-semibold text-slate-600">{tile.label}</p>
        </div>;
      })}
    </section>
    {typeof summary.paidPaise === "number" && <section className="grid grid-cols-3 gap-2">
      {[
        { label: "Paid", value: summary.paidPaise, tone: "bg-emerald-50 text-emerald-800 ring-emerald-200" },
        { label: "On Khata (due)", value: summary.creditPaise, tone: "bg-amber-50 text-amber-800 ring-amber-200" },
        { label: "To verify", value: summary.pendingPaise, tone: "bg-orange-50 text-orange-800 ring-orange-200" },
      ].map((item) => <div key={item.label} className={`rounded-2xl p-3 ring-1 ${item.tone}`}>
        <p className="text-[11px] font-bold uppercase tracking-wide">{item.label}</p>
        <p className="mt-1 text-base font-extrabold">{rupees(item.value)}</p>
      </div>)}
    </section>}
    <p className="px-1 text-sm text-slate-600">This month: <b className="text-slate-900">{summary.thisMonthOrders} order{summary.thisMonthOrders === 1 ? "" : "s"}</b>{" \u00B7 "}<b className="text-slate-900">{rupees(summary.thisMonthPaise)}</b></p>

    <section className="dx-rise rounded-3xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
      <h2 className="mb-3 text-base font-bold text-slate-900">Orders by stage</h2>
      {summary.totalOrders > 0 && <div className="mb-3 flex h-3 overflow-hidden rounded-full bg-slate-100">
        {STAGES.map((stage) => summary.stageCounts[stage.key] > 0 && <span key={stage.key} className={stage.dot} style={{ width: `${(summary.stageCounts[stage.key] / summary.totalOrders) * 100}%` }} />)}
      </div>}
      <div className="grid grid-cols-3 gap-2">
        {STAGES.map((stage) => {
          const StageIcon = stage.icon;
          const selected = filter === stage.key;
          return <button key={stage.key} type="button" onClick={() => setFilter(selected ? "ALL" : stage.key)} className={`dx-press flex flex-col items-center rounded-2xl px-2 py-3 ring-1 transition ${selected ? "bg-slate-900 text-white ring-slate-900" : stage.chip}`}>
            <StageIcon className="h-6 w-6" weight="duotone" />
            <span className="mt-1 text-xl font-extrabold">{summary.stageCounts[stage.key]}</span>
            <span className="text-[11px] font-bold">{stage.label}</span>
          </button>;
        })}
      </div>
    </section>

    <div className="flex gap-2 overflow-x-auto pb-1">
      {([["ALL", `All (${summary.totalOrders})`], ["ACTIVE", `Running (${active})`]] as const).map(([key, label]) => <button key={key} type="button" onClick={() => setFilter(key)} className={`dx-press shrink-0 rounded-full px-4 py-2 text-sm font-bold ring-1 ${filter === key ? "bg-slate-900 text-white ring-slate-900" : "bg-white text-slate-700 ring-slate-200"}`}>{label}</button>)}
      {filter !== "ALL" && filter !== "ACTIVE" && <span className="shrink-0 rounded-full bg-slate-900 px-4 py-2 text-sm font-bold text-white">{stageInfo(filter).label} ({shown.length})</span>}
    </div>

    {shown.length === 0 ? <div className="rounded-3xl bg-white p-8 text-center shadow-sm ring-1 ring-slate-200">
      <Box3D className="mx-auto h-16 w-16" />
      <p className="mt-2 font-bold text-slate-900">{summary.totalOrders === 0 ? "No orders yet" : "No orders here"}</p>
      <p className="text-sm text-slate-500">{summary.totalOrders === 0 ? "Orders from this distributor will show here." : "Try another stage."}</p>
    </div> : <div className="space-y-3">
      {shown.map((order) => <OrderCard key={order.id} order={order} open={openId === order.id} highlight={order.id === focusOrderId} onToggle={() => setOpenId((current) => current === order.id ? null : order.id)} />)}
    </div>}
    {data.truncated && <p className="text-center text-xs text-slate-500">Showing the latest 150 orders.</p>}
  </div>;
}

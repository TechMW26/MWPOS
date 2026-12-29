"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Clock, MapPin, Phone, UserCircle, Warehouse } from "@phosphor-icons/react";
import { usePortal } from "@/lib/client/use-portal";
import { orderNumber, rupees, timeAgo } from "@/components/distributor-shared";
import { PAYMENT_TONE_CLASS, type PaymentTone } from "@/lib/orders/payment-labels";
import type { InsightStage } from "@/lib/services/distributor-insights";

type CfProfile = {
  cf: { uid: string; name: string; phone: string | null; altPhone: string | null; isActive: boolean; createdAt: string };
  regions: Array<{ id: string; name: string; state: string; districts: string[] }>;
  asms: Array<{ uid: string; name: string; phone: string | null; approvalStatus: string | null; distributors: number }>;
  summary: { totalOrders: number; totalPaise: number; thisMonthOrders: number; thisMonthPaise: number; waiting: number; stageCounts: Record<InsightStage, number>; paidPaise: number; creditPaise: number; pendingPaise: number; lastOrderAt: string | null };
  orders: Array<{ id: string; createdAt: string; stage: InsightStage; totalPaise: number; distributorId: string; distributorName: string; distributorCode: string | null; asmName: string | null; paymentLabel: string; paymentTone: PaymentTone; pauseReason: string | null }>;
  truncated: boolean;
};

const STAGES: Array<{ key: InsightStage | "ALL"; label: string; cls: string }> = [
  { key: "ALL", label: "All", cls: "bg-slate-100 text-slate-700" },
  { key: "CF", label: "Waiting at C&F", cls: "bg-violet-100 text-violet-800" },
  { key: "PACKING", label: "Packing", cls: "bg-sky-100 text-sky-800" },
  { key: "DISPATCHED", label: "On the way", cls: "bg-indigo-100 text-indigo-800" },
  { key: "DELIVERED", label: "Delivered", cls: "bg-emerald-100 text-emerald-800" },
  { key: "APPROVAL", label: "Approval", cls: "bg-amber-100 text-amber-800" },
  { key: "CANCELLED", label: "Cancelled", cls: "bg-slate-100 text-slate-500" },
];
const stageCls = (stage: InsightStage) => STAGES.find((item) => item.key === stage)?.cls ?? "";
const stageLabel = (stage: InsightStage) => STAGES.find((item) => item.key === stage)?.label ?? stage;

export function CfProfileView({ uid }: { uid: string }) {
  const { base, isAdmin } = usePortal();
  const distributorsHref = isAdmin ? "/admin/distributors" : "/superadmin/stores";
  const [data, setData] = useState<CfProfile | null>(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<InsightStage | "ALL">("ALL");
  const [payFilter, setPayFilter] = useState<PaymentTone | "ALL">("ALL");

  useEffect(() => {
    fetch(`/api/admin/cfs/${uid}`)
      .then(async (r) => { const body = await r.json().catch(() => null); if (!r.ok) throw new Error(body?.message || "Could not load C&F"); return body; })
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : "Could not load C&F"));
  }, [uid]);

  const shown = useMemo(() => (data?.orders ?? []).filter((order) => (filter === "ALL" || order.stage === filter) && (payFilter === "ALL" || order.paymentTone === payFilter)), [data, filter, payFilter]);

  if (error) return <div className="space-y-3 p-2"><Link href={`${base}/cfs`} className="text-sm font-bold text-blue-700">Back to C&amp;F list</Link><p className="rounded-xl bg-red-50 p-4 text-red-700">{error}</p></div>;
  if (!data) return <div className="space-y-3">{[0, 1, 2, 3].map((i) => <div key={i} className="h-20 animate-pulse rounded-2xl bg-slate-100" />)}</div>;

  const s = data.summary;
  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <Link href={`${base}/cfs`} className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-2 text-sm font-bold text-slate-700 shadow-sm ring-1 ring-slate-200"><ArrowLeft className="h-4 w-4" weight="bold" />C&amp;F list</Link>

      <header className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-violet-700 via-fuchsia-700 to-rose-600 p-5 text-white shadow-lg">
        <div className="absolute -right-10 -top-10 h-40 w-40 rounded-full bg-white/10" />
        <div className="flex items-center gap-3">
          <span className="rounded-2xl bg-white/20 p-3"><Warehouse className="h-8 w-8" weight="fill" /></span>
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-white/70">C&amp;F partner</p>
            <h1 className="text-2xl font-extrabold">{data.cf.name}</h1>
            {!data.cf.isActive && <span className="mt-1 inline-block rounded-full bg-white/25 px-2 py-0.5 text-xs font-bold">Inactive</span>}
          </div>
        </div>
        <div className="mt-4 flex flex-wrap gap-2 text-sm font-semibold">
          {data.cf.phone && <a href={`tel:${data.cf.phone}`} className="flex items-center gap-1.5 rounded-xl bg-white px-3 py-2 text-violet-900"><Phone className="h-4 w-4" weight="fill" />{data.cf.phone}</a>}
          {data.cf.altPhone && <a href={`tel:${data.cf.altPhone}`} className="flex items-center gap-1.5 rounded-xl bg-white/15 px-3 py-2"><Phone className="h-4 w-4" />Alt: {data.cf.altPhone}</a>}
          {data.regions.map((region) => <span key={region.id} className="flex items-center gap-1.5 rounded-xl bg-white/15 px-3 py-2"><MapPin className="h-4 w-4" weight="fill" />{region.name}, {region.state}</span>)}
        </div>
      </header>

      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200"><p className="text-xs font-bold uppercase text-slate-500">Total orders</p><p className="mt-1 text-2xl font-extrabold">{s.totalOrders}</p><p className="text-xs text-slate-500">{rupees(s.totalPaise)}</p></div>
        <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200"><p className="text-xs font-bold uppercase text-slate-500">This month</p><p className="mt-1 text-2xl font-extrabold">{s.thisMonthOrders}</p><p className="text-xs text-slate-500">{rupees(s.thisMonthPaise)}</p></div>
        <div className="rounded-2xl bg-violet-50 p-4 ring-1 ring-violet-200"><p className="text-xs font-bold uppercase text-violet-700">Waiting at C&amp;F</p><p className="mt-1 text-2xl font-extrabold text-violet-900">{s.waiting}</p><p className="text-xs text-violet-700">need forward / action</p></div>
        <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200"><p className="text-xs font-bold uppercase text-slate-500">Last order</p><p className="mt-1 text-lg font-extrabold">{s.lastOrderAt ? timeAgo(s.lastOrderAt) : "None yet"}</p></div>
      </section>

      <section>
        <h2 className="mb-2 px-1 text-sm font-extrabold uppercase tracking-wide text-slate-500">Payment history</h2>
        <div className="grid grid-cols-3 gap-2">
          {([["paid", "Paid", s.paidPaise, "bg-emerald-50 text-emerald-800 ring-emerald-200"], ["credit", "On Khata (due)", s.creditPaise, "bg-amber-50 text-amber-800 ring-amber-200"], ["pending", "To verify", s.pendingPaise, "bg-orange-50 text-orange-800 ring-orange-200"]] as const).map(([tone, label, value, cls]) => (
            <button key={tone} type="button" onClick={() => setPayFilter(payFilter === tone ? "ALL" : tone)} className={`rounded-2xl p-3 text-left ring-1 transition ${cls} ${payFilter === tone ? "ring-2 ring-offset-1" : ""}`}>
              <p className="text-[11px] font-bold uppercase">{label}</p>
              <p className="mt-1 text-lg font-extrabold">{rupees(value)}</p>
              <p className="text-[11px] opacity-70">{payFilter === tone ? "Showing only these" : "Tap to filter"}</p>
            </button>
          ))}
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-[1fr_2fr]">
        <div className="space-y-2">
          <h2 className="px-1 text-sm font-extrabold uppercase tracking-wide text-slate-500">ASMs under this C&amp;F ({data.asms.length})</h2>
          {data.asms.length === 0 && <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-500">No ASM linked yet.</p>}
          {data.asms.map((asm) => (
            <Link key={asm.uid} href={`${base}/store-managers/${asm.uid}`} className="flex items-center gap-3 rounded-xl bg-white p-3 shadow-sm ring-1 ring-slate-200 hover:ring-blue-300">
              <UserCircle className="h-8 w-8 text-blue-600" weight="fill" />
              <span className="min-w-0 flex-1"><span className="block truncate font-bold">{asm.name}</span><span className="block text-xs text-slate-500">{asm.distributors} distributors{asm.approvalStatus === "PENDING" ? " \u00B7 waiting approval" : ""}</span></span>
            </Link>
          ))}
        </div>

        <div className="space-y-2">
          <h2 className="px-1 text-sm font-extrabold uppercase tracking-wide text-slate-500">Orders</h2>
          <div className="flex flex-wrap gap-1.5">
            {STAGES.map((stage) => {
              const count = stage.key === "ALL" ? s.totalOrders : s.stageCounts[stage.key];
              if (stage.key !== "ALL" && !count) return null;
              return <button key={stage.key} type="button" onClick={() => setFilter(stage.key)} className={`rounded-full px-3 py-1 text-xs font-bold ${filter === stage.key ? "bg-slate-900 text-white" : stage.cls}`}>{stage.label} ({count})</button>;
            })}
          </div>
          {shown.length === 0 && <p className="rounded-xl bg-slate-50 p-4 text-center text-sm text-slate-500">No orders here.</p>}
          <ul className="divide-y rounded-xl border bg-white">
            {shown.map((order) => (
              <li key={order.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-3">
                <span className="min-w-0 flex-1">
                  <Link href={`${base}/orders/${order.id}`} className="font-bold text-slate-900 hover:underline">{orderNumber(order.id)}</Link>
                  <Link href={`${distributorsHref}/${order.distributorId}`} className="block truncate text-sm text-blue-700 hover:underline">{order.distributorName}{order.distributorCode ? ` (${order.distributorCode})` : ""}</Link>
                  <span className="flex items-center gap-1 text-xs text-slate-500"><Clock className="h-3 w-3" />{timeAgo(order.createdAt)}{order.asmName ? ` \u00B7 ASM ${order.asmName}` : ""}</span>
                  {order.pauseReason && <span className="mt-1 inline-block rounded-md bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800">Paused: {order.pauseReason}</span>}
                </span>
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${stageCls(order.stage)}`}>{stageLabel(order.stage)}</span>
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${PAYMENT_TONE_CLASS[order.paymentTone]}`}>{order.paymentLabel}</span>
                <span className="ml-auto shrink-0 text-right font-extrabold">{rupees(order.totalPaise)}</span>
              </li>
            ))}
          </ul>
          {data.truncated && <p className="text-center text-xs text-slate-500">Showing latest 300 orders.</p>}
        </div>
      </section>
    </div>
  );
}

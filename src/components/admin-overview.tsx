"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, CaretDown, CheckCircle, Clock, MagnifyingGlass, Storefront, Truck, UserCircle, UsersThree, Warehouse, X } from "@phosphor-icons/react";
import { usePortal } from "@/lib/client/use-portal";
import { distributorMatches } from "@/lib/client/distributor-search";
import { orderNumber, rupees, timeAgo } from "@/components/distributor-shared";
import { PAYMENT_TONE_CLASS } from "@/lib/orders/payment-labels";
import type { DistributorInsights, InsightStage } from "@/lib/services/distributor-insights";

type TeamStats = {
  counts: {
    asms: { total: number; approved: number; pending: number };
    cfs: { total: number; withAsms: number };
    distributors: { total: number; pendingApproval: number; checklistPending: number };
    orders30: number;
  };
};
type StoreLite = { id: string; name: string; code?: string | null; city?: string | null; state?: string | null; districtId?: string | null; phone?: string | null; gstin?: string | null; isActive?: boolean };

const STAGE_CHIP: Record<InsightStage, { label: string; cls: string }> = {
  APPROVAL: { label: "Waiting for approval", cls: "bg-amber-100 text-amber-800" },
  CF: { label: "With C&F", cls: "bg-violet-100 text-violet-800" },
  PACKING: { label: "Packing", cls: "bg-sky-100 text-sky-800" },
  DISPATCHED: { label: "On the way", cls: "bg-indigo-100 text-indigo-800" },
  DELIVERED: { label: "Delivered", cls: "bg-emerald-100 text-emerald-800" },
  CANCELLED: { label: "Cancelled", cls: "bg-slate-100 text-slate-500" },
};

function TeamCard({ href, title, value, note, icon, tone }: { href: string; title: string; value: number | string; note: string; icon: React.ReactNode; tone: string }) {
  return (
    <Link href={href} className={`group relative overflow-hidden rounded-2xl bg-gradient-to-br p-4 text-white shadow-md transition hover:-translate-y-0.5 hover:shadow-lg ${tone}`}>
      <div className="absolute -right-4 -top-4 h-20 w-20 rounded-full bg-white/10" />
      <div className="flex items-center justify-between">
        <span className="rounded-xl bg-white/20 p-2">{icon}</span>
        <ArrowRight className="h-5 w-5 opacity-70 transition group-hover:translate-x-1" weight="bold" />
      </div>
      <p className="mt-3 text-3xl font-extrabold leading-none">{value}</p>
      <p className="mt-1 text-sm font-bold">{title}</p>
      <p className="mt-0.5 text-xs text-white/80">{note}</p>
    </Link>
  );
}

export function AdminOverview() {
  const { base, isAdmin } = usePortal();
  const distributorsHref = isAdmin ? "/admin/distributors" : "/superadmin/stores";
  const [stats, setStats] = useState<TeamStats | null>(null);
  const [stores, setStores] = useState<StoreLite[]>([]);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<StoreLite | null>(null);
  const [detail, setDetail] = useState<DistributorInsights | null>(null);
  const [detailError, setDetailError] = useState("");
  const [loadingDetail, setLoadingDetail] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetch("/api/admin/team-stats").then((r) => (r.ok ? r.json() : null)).then(setStats).catch(() => setStats(null));
    fetch("/api/stores?type=DISTRIBUTOR").then((r) => (r.ok ? r.json() : [])).then((list) => setStores(Array.isArray(list) ? list.filter((s: StoreLite) => s.isActive !== false) : [])).catch(() => setStores([]));
  }, []);

  useEffect(() => {
    const close = (event: MouseEvent) => { if (boxRef.current && !boxRef.current.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  useEffect(() => {
    if (!picked) { setDetail(null); return; }
    let alive = true;
    setLoadingDetail(true); setDetailError(""); setDetail(null);
    fetch(`/api/asm/distributors/${picked.id}`)
      .then(async (r) => { const body = await r.json().catch(() => null); if (!r.ok) throw new Error(body?.message || "Could not load orders"); return body; })
      .then((body) => { if (alive) setDetail(body); })
      .catch((error) => { if (alive) setDetailError(error instanceof Error ? error.message : "Could not load orders"); })
      .finally(() => { if (alive) setLoadingDetail(false); });
    return () => { alive = false; };
  }, [picked]);

  const matches = useMemo(() => stores.filter((store) => distributorMatches(store, query)).slice(0, 40), [stores, query]);
  const recent = detail?.orders.slice(0, 8) ?? [];
  const c = stats?.counts;

  return (
    <section className="min-w-0 space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <TeamCard href={`${base}/store-managers`} title="ASMs" value={c?.asms.total ?? "-"} note={c ? `${c.asms.approved} approved${c.asms.pending ? ` \u00B7 ${c.asms.pending} waiting` : ""}` : "Loading..."} icon={<UserCircle className="h-6 w-6" weight="fill" />} tone="from-blue-600 to-indigo-600" />
        <TeamCard href={`${base}/cfs`} title="C&F" value={c?.cfs.total ?? "-"} note={c ? `${c.cfs.withAsms} with ASMs linked` : "Loading..."} icon={<Warehouse className="h-6 w-6" weight="fill" />} tone="from-violet-600 to-fuchsia-600" />
        <TeamCard href={distributorsHref} title="Distributors" value={c?.distributors.total ?? "-"} note={c ? `${c.distributors.pendingApproval} to approve \u00B7 ${c.distributors.checklistPending} checklist open` : "Loading..."} icon={<Storefront className="h-6 w-6" weight="fill" />} tone="from-emerald-600 to-teal-600" />
        <TeamCard href={`${base}/orders`} title="Orders (30 days)" value={c?.orders30 ?? "-"} note="Cancelled not counted" icon={<Truck className="h-6 w-6" weight="fill" />} tone="from-orange-500 to-rose-500" />
      </div>

      <div className="min-w-0 rounded-2xl border bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">Distributor orders &amp; payments</h2>
            <p className="text-sm text-slate-500">Pick a distributor to see their recent orders and payment status.</p>
          </div>
          {picked && <Link href={`${distributorsHref}/${picked.id}`} className="flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-2 text-sm font-bold text-white">Full profile <ArrowRight className="h-4 w-4" weight="bold" /></Link>}
        </div>

        <div ref={boxRef} className="relative mt-3">
          <button type="button" onClick={() => setOpen((v) => !v)} className="flex w-full items-center gap-3 rounded-xl border-2 border-slate-200 bg-slate-50 px-3 py-3 text-left hover:border-blue-400">
            <Storefront className="h-5 w-5 text-blue-600" weight="fill" />
            <span className="min-w-0 flex-1 truncate font-semibold text-slate-800">{picked ? `${picked.name}${picked.code ? ` (${picked.code})` : ""}` : "Select a distributor"}</span>
            {picked && <span role="button" tabIndex={0} onClick={(event) => { event.stopPropagation(); setPicked(null); }} className="rounded-full p-1 hover:bg-slate-200"><X className="h-4 w-4" /></span>}
            <CaretDown className="h-4 w-4 text-slate-500" weight="bold" />
          </button>
          {open && (
            <div className="absolute z-30 mt-2 w-full rounded-xl border bg-white shadow-xl">
              <div className="flex items-center gap-2 border-b px-3 py-2">
                <MagnifyingGlass className="h-4 w-4 text-slate-400" />
                <input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search name, code, city or phone" className="w-full bg-transparent py-1 text-sm outline-none" />
              </div>
              <div className="max-h-72 overflow-y-auto py-1">
                {matches.length === 0 && <p className="px-3 py-4 text-center text-sm text-slate-500">No distributor found</p>}
                {matches.map((store) => (
                  <button key={store.id} type="button" onClick={() => { setPicked(store); setOpen(false); setQuery(""); }} className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-blue-50 ${picked?.id === store.id ? "bg-blue-50" : ""}`}>
                    <span className="min-w-0"><span className="block truncate font-semibold text-slate-800">{store.name}</span><span className="block truncate text-xs text-slate-500">{[store.city, store.state].filter(Boolean).join(", ")}</span></span>
                    {store.code && <span className="shrink-0 rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-600">{store.code}</span>}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {!picked && <div className="mt-4 flex items-center gap-3 rounded-xl bg-blue-50 p-4 text-sm text-blue-900"><UsersThree className="h-6 w-6" weight="duotone" />{stores.length} distributors. Choose one above to see orders and payments.</div>}
        {picked && loadingDetail && <div className="mt-4 space-y-2">{[0, 1, 2].map((i) => <div key={i} className="h-14 animate-pulse rounded-xl bg-slate-100" />)}</div>}
        {picked && detailError && <p className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{detailError}</p>}

        {detail && (
          <div className="mt-4 space-y-3">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div className="min-w-0 rounded-xl bg-slate-50 p-3"><p className="text-[11px] font-bold uppercase text-slate-500">Orders</p><p className="text-[15px] font-extrabold [overflow-wrap:anywhere] sm:text-lg">{detail.summary.totalOrders}</p></div>
              <div className="min-w-0 rounded-xl bg-emerald-50 p-3"><p className="text-[11px] font-bold uppercase text-emerald-700">Paid</p><p className="text-[15px] font-extrabold [overflow-wrap:anywhere] text-emerald-800 sm:text-lg">{rupees(detail.summary.paidPaise)}</p></div>
              <div className="min-w-0 rounded-xl bg-amber-50 p-3"><p className="text-[11px] font-bold uppercase text-amber-700">On Khata (due)</p><p className="text-[15px] font-extrabold [overflow-wrap:anywhere] text-amber-800 sm:text-lg">{rupees(detail.summary.creditPaise)}</p></div>
              <div className="min-w-0 rounded-xl bg-orange-50 p-3"><p className="text-[11px] font-bold uppercase text-orange-700">To verify</p><p className="text-[15px] font-extrabold [overflow-wrap:anywhere] text-orange-800 sm:text-lg">{rupees(detail.summary.pendingPaise)}</p></div>
            </div>
            {recent.length === 0 && <p className="rounded-xl bg-slate-50 p-4 text-center text-sm text-slate-500">No orders yet from this distributor.</p>}
            <ul className="divide-y rounded-xl border">
              {recent.map((order) => (
                <li key={order.id}>
                  {/* Phone: number + amount on top, chips below. Wide screen: one line. */}
                  <Link href={`${base}/orders/${order.id}`} className="block px-3 py-3 hover:bg-slate-50 sm:flex sm:items-center sm:gap-3">
                    <span className="flex items-start justify-between gap-3 sm:min-w-0 sm:flex-1">
                      <span className="min-w-0">
                        <span className="block font-bold text-slate-900">{orderNumber(order.id)}</span>
                        <span className="flex min-w-0 items-center gap-1 text-xs text-slate-500"><Clock className="h-3 w-3 shrink-0" /><span className="truncate">{timeAgo(order.createdAt)}{order.source.name ? ` \u00B7 by ${order.source.name}` : ""}</span></span>
                      </span>
                      <span className="shrink-0 text-right font-extrabold text-slate-900 sm:hidden">{rupees(order.totalPaise)}</span>
                    </span>
                    <span className="mt-2 flex flex-wrap items-center gap-1.5 sm:mt-0 sm:shrink-0">
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${STAGE_CHIP[order.stage].cls}`}>{order.stage === "DELIVERED" && <CheckCircle className="mr-0.5 inline h-3 w-3" weight="fill" />}{STAGE_CHIP[order.stage].label}</span>
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${PAYMENT_TONE_CLASS[order.payment.tone]}`}>{order.payment.label}</span>
                    </span>
                    <span className="hidden w-32 shrink-0 text-right font-extrabold text-slate-900 sm:block">{rupees(order.totalPaise)}</span>
                  </Link>
                </li>
              ))}
            </ul>
            {detail.orders.length > recent.length && <Link href={`${distributorsHref}/${picked!.id}`} className="block text-center text-sm font-bold text-blue-700 hover:underline">See all {detail.summary.totalOrders} orders</Link>}
          </div>
        )}
      </div>
    </section>
  );
}

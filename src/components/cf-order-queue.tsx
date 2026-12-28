"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Check, ChevronRight, Loader2, PackageCheck, RefreshCw, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getJson, invalidateJson } from "@/lib/client/api-cache";
import { formatCurrency } from "@/lib/utils";

type QueueOrder = { id: string; status: string; totalPaise: number; createdAt: string; context?: { distributor?: { name?: string } }; distributorName?: string; pausedAt?: string | null; pauseReason?: string | null };

const STATUS_LABEL: Record<string, string> = {
  PENDING_CF_APPROVAL: "Needs forwarding", CF_APPROVED: "Forwarded to company", ALLOCATED: "Approved by company", PICKING: "Being packed",
  PACKED: "Packed", SHIPPED: "Shipped", DELIVERED: "Delivered", CANCELLED: "Cancelled", CF_REJECTED: "Rejected by you", REJECTED: "Rejected",
};

// C&F queue: orders accepted by distributors, to be forwarded to one Admin at the company.
export function CfOrderQueue() {
  const [orders, setOrders] = useState<QueueOrder[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [admins, setAdmins] = useState<Array<{ uid: string; name: string }>>([]);
  const [adminId, setAdminId] = useState("");

  async function load(force = false) {
    setLoading(true);
    const payload = await getJson<QueueOrder[]>(`/api/orders?days=365&limit=250${showAll ? "" : "&status=PENDING_CF_APPROVAL"}`, { ttlMs: 15_000, force });
    setOrders(Array.isArray(payload) ? payload : []);
    setSelected(new Set());
    setLoading(false);
  }
  useEffect(() => { load().catch(() => setLoading(false)); }, [showAll]);
  useEffect(() => { fetch("/api/orders/flow?admins=1", { cache: "no-store" }).then((r) => (r.ok ? r.json() : [])).then(setAdmins).catch(() => {}); }, []);

  // Paused orders stay in the list but cannot be forwarded until resumed.
  const pending = useMemo(() => orders.filter((order) => order.status === "PENDING_CF_APPROVAL" && !order.pausedAt), [orders]);
  function toggle(id: string) { setSelected((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next; }); }
  function selectAll() { setSelected((current) => current.size === pending.length ? new Set() : new Set(pending.map((order) => order.id))); }

  async function forward() {
    if (!adminId) { setMessage("Choose the Admin to forward to."); return; }
    setSending(true); setMessage("");
    let sent = 0; const failed: string[] = [];
    for (const orderId of Array.from(selected)) {
      const response = await fetch("/api/orders/flow", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orderId, action: "FORWARD", adminId }) });
      if (response.ok) sent += 1; else failed.push(`#${orderId.slice(0, 8)}: ${((await response.json().catch(() => ({}))) as { message?: string }).message || "failed"}`);
    }
    setSending(false);
    const adminName = admins.find((admin) => admin.uid === adminId)?.name || "Admin";
    setMessage([sent ? `${sent} order${sent === 1 ? "" : "s"} forwarded to ${adminName}.` : "", ...failed].filter(Boolean).join(" "));
    invalidateJson("/api/orders"); invalidateJson("/api/dashboard");
    await load(true);
  }

  return <div className="space-y-4">
    <div className="flex items-start justify-between gap-3 px-1">
      <div><h2 className="text-xl font-bold">Order queue</h2><p className="text-sm text-muted-foreground">Forward accepted orders to an Admin at the company</p></div>
      <button type="button" onClick={() => load(true)} className="flex h-11 w-11 items-center justify-center rounded-full bg-white shadow-sm" aria-label="Refresh"><RefreshCw className="h-4 w-4" /></button>
    </div>
    <div className="grid grid-cols-2 rounded-2xl bg-slate-100 p-1">
      <button type="button" onClick={() => setShowAll(false)} className={`h-10 rounded-xl text-sm font-bold ${!showAll ? "bg-white shadow-sm" : "text-muted-foreground"}`}>Needs forwarding</button>
      <button type="button" onClick={() => setShowAll(true)} className={`h-10 rounded-xl text-sm font-bold ${showAll ? "bg-white shadow-sm" : "text-muted-foreground"}`}>All orders</button>
    </div>
    {!showAll && pending.length > 0 && <div className="sticky top-20 z-10 space-y-2 rounded-[1.25rem] border bg-white/95 p-2 shadow-lg backdrop-blur">
      <div className="flex items-center gap-2">
        <button type="button" onClick={selectAll} className="flex h-11 flex-1 items-center justify-center rounded-xl bg-slate-100 text-sm font-bold"><span className={`mr-2 flex h-5 w-5 items-center justify-center rounded border ${selected.size === pending.length ? "border-primary bg-primary text-white" : ""}`}>{selected.size === pending.length && <Check className="h-3.5 w-3.5" />}</span>Select all ({pending.length})</button>
        <select aria-label="Forward to Admin" value={adminId} onChange={(event) => setAdminId(event.target.value)} className="h-11 flex-1 rounded-xl border bg-white px-2 text-sm font-semibold">
          <option value="">Choose Admin...</option>
          {admins.map((admin) => <option key={admin.uid} value={admin.uid}>{admin.name}</option>)}
        </select>
      </div>
      <Button className="h-11 w-full" disabled={selected.size === 0 || sending} onClick={forward}>{sending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}Forward {selected.size || ""} to Admin</Button>
    </div>}
    {message && <p className="rounded-xl bg-blue-50 px-3 py-2 text-sm font-medium text-blue-800">{message}</p>}
    {loading ? <div className="flex min-h-40 items-center justify-center text-muted-foreground"><Loader2 className="mr-2 h-5 w-5 animate-spin" />Loading orders</div>
      : orders.length === 0 ? <div className="rounded-[1.5rem] border bg-white p-10 text-center"><PackageCheck className="mx-auto mb-3 h-10 w-10 text-emerald-500" /><p className="font-bold">Nothing waiting</p><p className="mt-1 text-sm text-muted-foreground">All accepted orders are forwarded.</p></div>
      : <div className="space-y-2">{orders.map((order) => {
        const paused = Boolean(order.pausedAt); const canSelect = order.status === "PENDING_CF_APPROVAL" && !paused; const checked = selected.has(order.id); const name = order.context?.distributor?.name || order.distributorName || "Distributor";
        return <div key={order.id} className={`flex items-center gap-3 rounded-[1.4rem] border bg-white p-3 shadow-sm ${checked ? "border-primary ring-1 ring-primary" : ""}`}>
          {canSelect && <button type="button" onClick={() => toggle(order.id)} className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border ${checked ? "border-primary bg-primary text-white" : "bg-white"}`} aria-label={`${checked ? "Unselect" : "Select"} order ${order.id.slice(0, 8)}`}>{checked && <Check className="h-4 w-4" />}</button>}
          <Link href={`/cf/orders/${order.id}`} className="flex min-w-0 flex-1 items-center gap-3">
            <span className="min-w-0 flex-1"><span className="block truncate font-bold">{name}</span><span className="block text-xs text-muted-foreground">#{order.id.slice(0, 8).toUpperCase()} · {new Date(order.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" })} · {paused ? "Paused" : STATUS_LABEL[order.status] || order.status.replace(/_/g, " ")}</span>{paused && <span className="mt-1 inline-block rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">Paused: {order.pauseReason || "no reason"}</span>}</span>
            <span className="shrink-0 font-bold">{formatCurrency(order.totalPaise || 0)}</span>
            <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
          </Link>
        </div>;
      })}</div>}
  </div>;
}
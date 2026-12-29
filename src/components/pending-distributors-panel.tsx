"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, Loader2, MapPin, Phone, X } from "lucide-react";
import { onboardingSummary, type DistributorOnboarding } from "@/lib/distributor-onboarding";
import { creatorText, REJECT_REASONS } from "@/lib/distributor-approval";

type PendingStore = {
  id: string; name: string; code?: string | null; city?: string; state?: string; phone?: string;
  approvalStatus?: string; approvalBy?: string | null; approvalCfId?: string | null;
  createdByName?: string | null; createdByRole?: string | null; onboarding?: DistributorOnboarding | null;
};

// Admin: new distributors waiting to be confirmed. C&F-added ones wait for Admin;
// ASM-added ones wait for their C&F (Admin can still confirm them if needed).
export function PendingDistributorsPanel({ stores, cfName, onDone }: { stores: PendingStore[]; cfName: (uid?: string | null) => string; onDone: () => void }) {
  const pending = useMemo(() => stores.filter((store) => store.approvalStatus === "PENDING"), [stores]);
  const forAdmin = pending.filter((store) => store.approvalBy !== "C_AND_F");
  const forCf = pending.filter((store) => store.approvalBy === "C_AND_F");
  const [busyId, setBusyId] = useState("");
  const [rejecting, setRejecting] = useState<{ id: string; reason: string } | null>(null);
  const [error, setError] = useState("");
  const [showCf, setShowCf] = useState(false);
  const [focusId, setFocusId] = useState("");

  useEffect(() => {
    const focus = new URLSearchParams(window.location.search).get("focus") || "";
    setFocusId(focus);
  }, []);
  useEffect(() => {
    if (!focusId) return;
    if (forCf.some((store) => store.id === focusId)) setShowCf(true);
    const timer = window.setTimeout(() => document.getElementById(`pending-${focusId}`)?.scrollIntoView({ behavior: "smooth", block: "center" }), 80);
    return () => window.clearTimeout(timer);
  }, [focusId, forCf.length]); // eslint-disable-line react-hooks/exhaustive-deps

  async function decide(id: string, decision: "APPROVED" | "REJECTED", reason?: string) {
    setBusyId(id); setError("");
    try {
      const response = await fetch("/api/distributors/decision", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ storeId: id, decision, reason: reason ?? null }) });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.message || "Could not save");
      setRejecting(null);
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save");
    } finally {
      setBusyId("");
    }
  }

  if (!pending.length) return null;

  const card = (store: PendingStore, waitingForCf: boolean) => {
    const checklist = onboardingSummary(store.onboarding);
    const isRejecting = rejecting?.id === store.id;
    return (
      <div key={store.id} id={`pending-${store.id}`} className={`rounded-xl border bg-white p-3 ${focusId === store.id ? "ring-2 ring-amber-500" : ""}`}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="font-bold">{store.name}{store.code ? <span className="ml-2 font-mono text-xs text-slate-500">{store.code}</span> : null}</p>
            <p className="flex items-center gap-1 text-xs text-slate-500"><MapPin className="h-3 w-3" />{[store.city, store.state].filter(Boolean).join(", ")}{store.phone ? <><Phone className="ml-2 h-3 w-3" />{store.phone}</> : null}</p>
            {creatorText(store) && <p className="mt-1 text-xs font-semibold text-slate-700">{creatorText(store)}</p>}
            <p className={`text-xs ${checklist.complete ? "text-emerald-700" : "text-amber-700"}`}>Checklist: {checklist.text}</p>
            {waitingForCf && <p className="mt-1 text-xs font-semibold text-violet-700">Waiting for C&amp;F {cfName(store.approvalCfId) || ""}</p>}
          </div>
          {!isRejecting && (
            <div className="flex gap-2">
              <button type="button" disabled={busyId === store.id} onClick={() => setRejecting({ id: store.id, reason: "" })} className="flex h-9 items-center gap-1 rounded-lg border border-red-200 px-3 text-sm font-semibold text-red-700 hover:bg-red-50"><X className="h-4 w-4" />Reject</button>
              <button type="button" disabled={busyId === store.id} onClick={() => decide(store.id, "APPROVED")} className="flex h-9 items-center gap-1 rounded-lg bg-emerald-600 px-3 text-sm font-semibold text-white hover:bg-emerald-700">
                {busyId === store.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}Confirm
              </button>
            </div>
          )}
        </div>
        {isRejecting && (
          <div className="mt-3 space-y-2 rounded-lg bg-red-50 p-3">
            <p className="text-sm font-semibold text-red-900">Why not?</p>
            <div className="flex flex-wrap gap-1.5">
              {REJECT_REASONS.map((reason) => (
                <button key={reason} type="button" onClick={() => setRejecting({ id: store.id, reason })} className={`rounded-full px-3 py-1 text-xs font-semibold ${rejecting?.reason === reason ? "bg-red-600 text-white" : "bg-white text-red-700 ring-1 ring-red-200"}`}>{reason}</button>
              ))}
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={() => setRejecting(null)} className="h-9 rounded-lg border bg-white px-3 text-sm font-semibold">Back</button>
              <button type="button" disabled={!rejecting?.reason || busyId === store.id} onClick={() => decide(store.id, "REJECTED", rejecting?.reason)} className="h-9 rounded-lg bg-red-600 px-3 text-sm font-semibold text-white disabled:opacity-50">Reject</button>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <section className="space-y-3 rounded-2xl border-2 border-amber-300 bg-amber-50 p-4">
      <div>
        <h2 className="text-lg font-extrabold text-amber-950">New distributors to confirm</h2>
        <p className="text-sm text-amber-900">Distributors added by C&amp;F need your confirmation. Distributors added by an ASM are confirmed by their C&amp;F.</p>
      </div>
      {error && <p role="alert" className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{error}</p>}
      {forAdmin.length > 0 ? <div className="space-y-2">{forAdmin.map((store) => card(store, false))}</div> : <p className="rounded-lg bg-white/70 p-3 text-sm text-slate-600">Nothing waiting for you right now.</p>}
      {forCf.length > 0 && (
        <div>
          <button type="button" onClick={() => setShowCf((v) => !v)} className="text-sm font-bold text-violet-800 hover:underline">
            {showCf ? "Hide" : "Show"} {forCf.length} waiting for C&amp;F (you can confirm these too)
          </button>
          {showCf && <div className="mt-2 space-y-2">{forCf.map((store) => card(store, true))}</div>}
        </div>
      )}
    </section>
  );
}

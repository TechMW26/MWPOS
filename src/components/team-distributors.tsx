"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Check, ChevronRight, Loader2, MapPin, Phone, Plus, Search, Store, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { PhoneInput } from "@/components/ui/phone-input";
import { Select } from "@/components/ui/select";
import { getDistrictsForState } from "@/lib/indian-districts";
import { invalidateJson } from "@/lib/client/api-cache";
import type { Distributor } from "@/types/models";
import { OnboardingChecklist } from "@/components/onboarding-checklist";
import { EMPTY_ONBOARDING, onboardingProblem, onboardingSummary, type DistributorOnboarding } from "@/lib/distributor-onboarding";
import { distributorMatches } from "@/lib/client/distributor-search";
import { APPROVAL_TONE_CLASS, approvalBadge, creatorText, REJECT_REASONS } from "@/lib/distributor-approval";

const emptyForm = {
  name: "",
  phone: "",
  phoneCode: "+91",
  gstin: "",
  state: "",
  district: "",
  city: "",
  ward: "",
  address: "",
  pincode: "",
  ownerName: "",
  ownerPhone: "",
  ownerPhoneCode: "+91",
  altPhone: "",
};

type Role = "ASM" | "C_AND_F";
type Place = { state: string; district: string };

// Distributor list + Add form for ASM and C&F. C&F also confirms what its ASMs add.
export function TeamDistributors({ role }: { role: Role }) {
  const base = role === "ASM" ? "/asm" : "/cf";
  const isCf = role === "C_AND_F";
  const [distributors, setDistributors] = useState<Distributor[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [places, setPlaces] = useState<Place[]>([]);
  const [myUid, setMyUid] = useState("");
  const [focusId, setFocusId] = useState("");
  const [busyId, setBusyId] = useState("");
  const [rejecting, setRejecting] = useState<{ id: string; reason: string } | null>(null);
  const [actionError, setActionError] = useState("");
  const [form, setForm] = useState(emptyForm);
  const [onboarding, setOnboarding] = useState<DistributorOnboarding>(EMPTY_ONBOARDING);
  const [wardOptions, setWardOptions] = useState<string[]>([]);
  const [wardsLoading, setWardsLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  const districtsForState = useMemo(() => getDistrictsForState(form.state), [form.state]);
  const myStates = useMemo(() => Array.from(new Set(places.map((place) => place.state))), [places]);
  const myDistricts = useMemo(() => places.filter((place) => place.state === form.state).map((place) => place.district), [places, form.state]);
  const toConfirm = useMemo(() => isCf ? distributors.filter((item) => item.approvalStatus === "PENDING" && item.approvalBy === "C_AND_F" && (!myUid || item.approvalCfId === myUid)) : [], [distributors, isCf, myUid]);
  const filtered = useMemo(() => {
    const confirmIds = new Set(toConfirm.map((item) => item.id));
    return distributors
      .filter((item) => !confirmIds.has(item.id))
      .filter((item) => distributorMatches(item, search))
      .sort((a, b) => Number(a.approvalStatus === "APPROVED") - Number(b.approvalStatus === "APPROVED") || a.name.localeCompare(b.name));
  }, [distributors, search, toConfirm]);

  async function load() {
    const [distributorsResponse, sessionResponse, placesResponse] = await Promise.all([
      fetch("/api/distributors", { cache: "no-store" }),
      fetch("/api/auth/session", { cache: "no-store" }),
      fetch("/api/distributors/territory", { cache: "no-store" }),
    ]);
    const [list, session, territory] = await Promise.all([distributorsResponse.json(), sessionResponse.json(), placesResponse.json().catch(() => null)]);
    setDistributors(Array.isArray(list) ? list : []);
    setMyUid(session?.user?.uid || "");
    setPlaces(Array.isArray(territory?.districts) ? territory.districts : []);
    setLoading(false);
  }

  useEffect(() => {
    load().catch(() => setLoading(false));
    const params = new URLSearchParams(window.location.search);
    if (params.get("add") === "1") setOpen(true);
    setFocusId(params.get("focus") || "");
  }, []);

  useEffect(() => {
    if (!focusId || loading) return;
    const element = document.getElementById(`dist-${focusId}`);
    element?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [focusId, loading]);

  async function decide(id: string, decision: "APPROVED" | "REJECTED", reason?: string) {
    setBusyId(id);
    setActionError("");
    try {
      const response = await fetch("/api/distributors/decision", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ storeId: id, decision, reason: reason ?? null }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.message || "Could not save");
      setRejecting(null);
      invalidateJson("/api/stores");
      invalidateJson("/api/marketplace");
      await load();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Could not save");
    } finally {
      setBusyId("");
    }
  }

  useEffect(() => {
    if (!form.state || !form.city) {
      setWardOptions([]);
      setWardsLoading(false);
      return;
    }
    const controller = new AbortController();
    setWardsLoading(true);
    fetch(`/api/geo/areas?state=${encodeURIComponent(form.state)}&city=${encodeURIComponent(form.city)}`, {
      signal: controller.signal,
    })
      .then((response) => response.ok ? response.json() : [])
      .then((areas) => setWardOptions(Array.isArray(areas) ? areas : []))
      .catch((error) => {
        if (error instanceof Error && error.name !== "AbortError") setWardOptions([]);
      })
      .finally(() => {
        if (!controller.signal.aborted) setWardsLoading(false);
      });
    return () => controller.abort();
  }, [form.state, form.city]);

  function closeForm() {
    if (saving) return;
    setMessage("");
    setOpen(false);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const onboardingIssue = onboardingProblem(onboarding);
    if (onboardingIssue) { setMessage(onboardingIssue); return; }
    setSaving(true);
    setMessage("");
    const districtId = `${form.state}|${form.district}|${form.city}|${form.ward}`;
    try {
      const response = await fetch("/api/stores", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name,
          type: "DISTRIBUTOR",
          districtId,
          address: form.address,
          city: form.city,
          state: form.state,
          pincode: form.pincode,
          phone: `${form.phoneCode} ${form.phone}`,
          gstin: form.gstin || null,
          altPhone: form.altPhone.trim() || null,
          ownerName: form.ownerName || null,
          ownerPhone: form.ownerPhone ? `${form.ownerPhoneCode} ${form.ownerPhone}` : null,
          ownerEmail: null,
          email: null,
          logoUrl: null,
          onboarding,
        }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        const fieldErrors = payload?.errors?.fieldErrors
          ? Object.entries(payload.errors.fieldErrors)
              .flatMap(([field, errors]) => (errors as string[]).map((error) => `${field}: ${error}`))
              .join(", ")
          : "";
        throw new Error(fieldErrors || payload?.message || "Unable to add distributor.");
      }
      invalidateJson("/api/stores");
      invalidateJson("/api/marketplace");
      invalidateJson("/api/dashboard");
      setForm(emptyForm);
      setOnboarding(EMPTY_ONBOARDING);
      setOpen(false);
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to add distributor.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3 px-1">
        <div>
          <h2 className="text-xl font-bold">{isCf ? "Distributors in my region" : "My distributors"}</h2>
          <p className="text-sm text-muted-foreground">{isCf ? "Confirm new distributors from your ASMs and add new ones" : "Add clients and place their orders"}</p>
        </div>
        <Button onClick={() => setOpen(true)} className="rounded-full">
          <Plus className="mr-1.5 h-4 w-4" />Add
        </Button>
      </div>

      {toConfirm.length > 0 && (
        <section className="space-y-2 rounded-[1.5rem] border-2 border-amber-300 bg-amber-50 p-3">
          <p className="px-1 text-sm font-extrabold text-amber-900">To confirm ({toConfirm.length})</p>
          {actionError && <p role="alert" className="rounded-xl bg-red-50 p-2 text-sm text-red-700">{actionError}</p>}
          {toConfirm.map((item) => {
            const checklist = onboardingSummary(item.onboarding);
            const isRejecting = rejecting?.id === item.id;
            return (
              <div key={item.id} id={`dist-${item.id}`} className={`rounded-2xl bg-white p-4 shadow-sm ${focusId === item.id ? "ring-2 ring-amber-500" : ""}`}>
                <div className="flex items-start gap-3">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-amber-100 font-bold text-amber-800">{item.name.charAt(0).toUpperCase()}</span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-bold">{item.name}</p>
                    {item.code && <p className="text-[11px] font-bold tracking-wide text-slate-500">{item.code}</p>}
                    <p className="mt-0.5 flex items-center text-xs text-muted-foreground"><MapPin className="mr-1 h-3.5 w-3.5" />{item.city}, {item.state}</p>
                    {creatorText(item) && <p className="mt-1 text-xs font-semibold text-slate-600">{creatorText(item)}</p>}
                    <p className={`mt-1 text-xs font-semibold ${checklist.complete ? "text-emerald-700" : "text-amber-700"}`}>Checklist: {checklist.text}</p>
                  </div>
                </div>
                <div className="mt-2 flex gap-2 text-xs">
                  <a href={`tel:${item.phone}`} className="flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-1 font-semibold"><Phone className="h-3.5 w-3.5" />{item.phone}</a>
                </div>
                {isRejecting ? (
                  <div className="mt-3 space-y-2">
                    <p className="text-sm font-semibold">Why not?</p>
                    <div className="flex flex-wrap gap-1.5">
                      {REJECT_REASONS.map((reason) => (
                        <button key={reason} type="button" onClick={() => setRejecting({ id: item.id, reason })} className={`rounded-full px-3 py-1.5 text-xs font-semibold ${rejecting?.reason === reason ? "bg-red-600 text-white" : "bg-red-50 text-red-700"}`}>{reason}</button>
                      ))}
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <Button type="button" variant="outline" onClick={() => setRejecting(null)} disabled={busyId === item.id}>Back</Button>
                      <Button type="button" variant="destructive" onClick={() => decide(item.id, "REJECTED", rejecting?.reason)} disabled={!rejecting?.reason || busyId === item.id}>
                        {busyId === item.id ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <X className="mr-1 h-4 w-4" />}Reject
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <Button type="button" variant="outline" className="border-red-200 text-red-700" onClick={() => setRejecting({ id: item.id, reason: "" })} disabled={busyId === item.id}><X className="mr-1 h-4 w-4" />Reject</Button>
                    <Button type="button" className="bg-emerald-600 hover:bg-emerald-700" onClick={() => decide(item.id, "APPROVED")} disabled={busyId === item.id}>
                      {busyId === item.id ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Check className="mr-1 h-4 w-4" />}Confirm
                    </Button>
                  </div>
                )}
              </div>
            );
          })}
        </section>
      )}

      <label className="flex h-12 items-center gap-2 rounded-2xl border bg-white px-4 transition-shadow focus-within:ring-2 focus-within:ring-primary/25">
        <Search className="h-4 w-4 text-muted-foreground" />
        <input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          className="min-w-0 flex-1 bg-transparent text-sm outline-none"
          placeholder="Search name, code, city or phone"
          aria-label="Search distributors"
        />
      </label>

      {loading ? (
        <div className="flex min-h-40 items-center justify-center text-muted-foreground">
          <Loader2 className="mr-2 h-5 w-5 animate-spin" />Loading distributors
        </div>
      ) : filtered.length === 0 ? (
        <div className="animate-in rounded-[1.5rem] border bg-white p-10 text-center">
          <Store className="mx-auto mb-3 h-10 w-10 text-slate-300" />
          <p className="font-bold">No distributors found</p>
          <Button className="mt-4" onClick={() => setOpen(true)}>
            <Plus className="mr-2 h-4 w-4" />Add first distributor
          </Button>
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map((item, index) => (
            <div
              key={item.id}
              id={`dist-${item.id}`}
              className={`animate-in rounded-[1.45rem] border bg-white p-4 shadow-sm ${focusId === item.id ? "ring-2 ring-blue-500" : ""}`}
              style={{ animationDelay: `${Math.min(index, 6) * 35}ms` }}
            >
              <div className="flex items-start gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-blue-50 font-bold text-blue-700">
                  {item.name.charAt(0).toUpperCase()}
                </span>
                <div className="min-w-0 flex-1">
                  <Link href={`${base}/distributors/${item.id}`} className="block truncate font-bold text-blue-800 underline-offset-2 hover:underline">{item.name}</Link>
                  {item.code && <p className="mt-0.5 text-[11px] font-bold tracking-wide text-slate-500">{item.code}</p>}
                  <p className="mt-0.5 flex items-center text-xs text-muted-foreground">
                    <MapPin className="mr-1 h-3.5 w-3.5" />{item.city}, {item.state}
                  </p>
                  {item.approvalStatus !== "APPROVED" && creatorText(item) && <p className="mt-1 text-xs text-slate-500">{creatorText(item)}</p>}
                  {item.approvalStatus === "REJECTED" && item.rejectReason && <p className="mt-1 text-xs font-semibold text-red-700">Reason: {item.rejectReason}{item.decidedByName ? ` (by ${item.decidedByName})` : ""}</p>}
                </div>
                <span className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${APPROVAL_TONE_CLASS[approvalBadge(item).tone]}`}>{approvalBadge(item).label}</span>
              </div>
              <Link href={`${base}/distributors/${item.id}`} className="mt-3 flex h-10 items-center justify-center rounded-xl bg-blue-50 text-sm font-semibold text-blue-800 transition active:scale-[0.98]">
                See orders & status <ChevronRight className="ml-1 h-4 w-4" />
              </Link>
              {item.altPhone && <a href={`tel:${item.altPhone}`} className="mt-2 flex items-center justify-center gap-1 text-xs font-semibold text-blue-700"><Phone className="h-3.5 w-3.5" />Alternate: {item.altPhone}</a>}
              <div className={`mt-2 grid gap-2 ${isCf ? "grid-cols-1" : "grid-cols-2"}`}>
                <a href={`tel:${item.phone}`} className="flex h-11 items-center justify-center rounded-xl bg-slate-100 text-sm font-semibold transition active:scale-[0.98]">
                  <Phone className="mr-1.5 h-4 w-4" />Call
                </a>
                {!isCf && <Link href={`/asm/pos?distributor=${item.id}`} className="flex h-11 items-center justify-center rounded-xl bg-primary text-sm font-semibold text-primary-foreground transition active:scale-[0.98]">
                  Place order <ChevronRight className="ml-1 h-4 w-4" />
                </Link>}
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal open={open} title="Add distributor" onClose={closeForm} className="max-w-[520px]">
          <form onSubmit={submit} className="grid gap-4">
            <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{isCf ? "Admin will confirm this distributor before they can order." : "Your C&F will confirm this distributor before they can order (Admin, if you have no C&F)."}</p>
            <div className="grid gap-4">
              <Field label="Distributor name" required>
                <Input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} minLength={2} required placeholder="Business name" autoFocus />
              </Field>
              <Field label="Distributor phone" required>
                <PhoneInput value={form.phone} countryCode={form.phoneCode} onChange={(phone, phoneCode) => setForm({ ...form, phone, phoneCode })} required />
              </Field>
              <Field label="Alternate mobile (for calls)">
                <Input type="tel" inputMode="tel" value={form.altPhone} onChange={(event) => setForm({ ...form, altPhone: event.target.value })} placeholder="Optional" />
              </Field>
              <Field label="GSTIN">
                <Input value={form.gstin} onChange={(event) => setForm({ ...form, gstin: event.target.value.toUpperCase() })} placeholder="Optional" autoCapitalize="characters" />
              </Field>

              <div className="grid grid-cols-2 gap-3">
                <Field label="State" required>
                  <Select value={form.state} onChange={(event) => setForm({ ...form, state: event.target.value, district: "", city: "", ward: "" })} required>
                    <option value="">Select state</option>
                    {myStates.map((state) => <option key={state} value={state}>{state}</option>)}
                  </Select>
                </Field>
                <Field label="District" required>
                  <Select value={form.district} onChange={(event) => setForm({ ...form, district: event.target.value, city: "", ward: "" })} required disabled={!form.state}>
                    <option value="">{form.state ? "Select district" : "Select state first"}</option>
                    {myDistricts.map((district) => <option key={district} value={district}>{district}</option>)}
                  </Select>
                </Field>
                <Field label="City" required>
                  <Select value={form.city} onChange={(event) => setForm({ ...form, city: event.target.value, ward: "" })} required disabled={!form.district}>
                    <option value="">{form.district ? "Select city" : "Select district first"}</option>
                    {districtsForState.map((city) => <option key={city} value={city}>{city}</option>)}
                  </Select>
                </Field>
                <Field label="Ward / Area" required>
                  <Select value={form.ward} onChange={(event) => setForm({ ...form, ward: event.target.value })} required disabled={!form.city || wardsLoading}>
                    <option value="">{wardsLoading ? "Loading areas\u2026" : form.city ? "Select ward" : "Select city first"}</option>
                    {wardOptions.map((ward) => <option key={ward} value={ward}>{ward}</option>)}
                  </Select>
                </Field>
              </div>

              <Field label="Address" required>
                <Input value={form.address} onChange={(event) => setForm({ ...form, address: event.target.value })} minLength={5} required placeholder="Street and locality" />
              </Field>
              <Field label="Pincode" required>
                <Input value={form.pincode} onChange={(event) => setForm({ ...form, pincode: event.target.value.replace(/\D/g, "").slice(0, 6) })} inputMode="numeric" minLength={6} maxLength={6} required placeholder="6-digit pincode" />
              </Field>

              <div className="border-t pt-4">
                <p className="mb-3 text-sm font-bold">Owner details <span className="font-normal text-muted-foreground">(for OTP login)</span></p>
                <div className="grid gap-4">
                  <Field label="Owner name">
                    <Input value={form.ownerName} onChange={(event) => setForm({ ...form, ownerName: event.target.value })} placeholder="Optional" />
                  </Field>
                  <Field label="Owner phone">
                    <PhoneInput value={form.ownerPhone} countryCode={form.ownerPhoneCode} onChange={(ownerPhone, ownerPhoneCode) => setForm({ ...form, ownerPhone, ownerPhoneCode })} />
                  </Field>
                </div>
              </div>

              <OnboardingChecklist value={onboarding} onChange={setOnboarding} />

              {message && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{message}</p>}
              <Button type="submit" size="lg" className="sticky bottom-0 w-full rounded-2xl shadow-lg" disabled={saving || places.length === 0 || wardsLoading}>
                {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />}
                {saving ? "Adding\u2026" : "Add distributor"}
              </Button>
              {places.length === 0 && <p className="text-center text-xs text-red-600">{isCf ? "Your C&F account has no region yet. Ask Admin to add you to a region." : "Your ASM account has no region yet. Ask Admin to add you to a region."}</p>}
            </div>
          </form>
      </Modal>
    </div>
  );
}

function Field({ label, required, children }: { label: string; required?: boolean; children: React.ReactNode }) {
  return (
    <label className="grid gap-1.5 text-sm font-semibold">
      <span>{label}{required && <span className="text-red-500"> *</span>}</span>
      {children}
    </label>
  );
}

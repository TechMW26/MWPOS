"use client";

import { useEffect, useState } from "react";
import { CheckCircleIcon, ClockIcon, HourglassMediumIcon, PackageIcon, TruckIcon, XCircleIcon, type Icon } from "@phosphor-icons/react";

export type InboxOrder = {
  id: string;
  status: string;
  totalPaise: number;
  createdAt: string;
  paymentMode: string;
  title: string;
  imageUrl: string | null;
  asmName: string | null;
  items: Array<{ name: string; sku: string; quantity: number }>;
  placedBy?: { name: string; role: string | null } | null;
  pauseReason?: string | null;
};

// Who placed the order, shown as a small coloured tag: ASM, C&F, or the distributor.
export function SourceTag({ role, name }: { role?: string | null; name?: string | null }) {
  const who = role === "ASM" ? { label: "ASM", tone: "bg-violet-100 text-violet-800" }
    : role === "C_AND_F" ? { label: "C&F", tone: "bg-teal-100 text-teal-800" }
    : role === "DISTRIBUTOR" ? { label: "You", tone: "bg-slate-100 text-slate-600" }
    : role ? { label: "Admin", tone: "bg-slate-100 text-slate-600" } : null;
  if (!who) return null;
  return <span className={`inline-flex max-w-full items-center gap-1 truncate rounded-full px-2.5 py-0.5 text-xs font-bold ${who.tone}`}>
    {who.label === "You" ? "Placed by you" : `From ${who.label}`}{who.label !== "You" && name ? <span className="truncate font-medium">· {name}</span> : null}
  </span>;
}

// Whole rupees without ".00", e.g. 4200000 -> ₹42,000
export function rupees(paise: number): string {
  const value = (Number(paise) || 0) / 100;
  return "₹" + value.toLocaleString("en-IN", { maximumFractionDigits: Number.isInteger(value) ? 0 : 2, minimumFractionDigits: Number.isInteger(value) ? 0 : 2 });
}

export function orderNumber(id: string): string {
  return "#" + id.slice(0, 8).toUpperCase();
}

export function timeAgo(iso: string): string {
  const minutes = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

// Every internal status shown to the distributor as ONE icon + ONE simple word.
export type SimpleStatus = { label: string; icon: Icon; tone: string; text: string };
// Same as simpleStatus, but a C&F pause wins while the order is waiting with them.
export function orderStatus(status: string, pauseReason?: string | null): SimpleStatus {
  if (pauseReason && ["PENDING_CF_APPROVAL", "OTP_VERIFIED"].includes(status)) return { label: "Paused by C&F", icon: HourglassMediumIcon, tone: "bg-amber-100 text-amber-700", text: "text-amber-700" };
  return simpleStatus(status);
}
export function simpleStatus(status: string): SimpleStatus {
  if (["CANCELLED", "REJECTED"].includes(status)) return { label: "Cancelled", icon: XCircleIcon, tone: "bg-red-50 text-red-600", text: "text-red-600" };
  if (status === "CF_REJECTED") return { label: "Rejected by C&F", icon: XCircleIcon, tone: "bg-red-50 text-red-600", text: "text-red-600" };
  if (status === "DELIVERED") return { label: "Delivered", icon: CheckCircleIcon, tone: "bg-emerald-50 text-emerald-600", text: "text-emerald-600" };
  if (status === "SHIPPED") return { label: "In transit", icon: TruckIcon, tone: "bg-blue-50 text-blue-600", text: "text-blue-600" };
  if (status === "PACKED") return { label: "Packed", icon: PackageIcon, tone: "bg-indigo-50 text-indigo-600", text: "text-indigo-600" };
  if (["CF_APPROVED", "ALLOCATED", "PICKING"].includes(status)) return { label: "Being packed", icon: PackageIcon, tone: "bg-indigo-50 text-indigo-600", text: "text-indigo-600" };
  if (status === "PENDING_OTP") return { label: "Needs your approval", icon: HourglassMediumIcon, tone: "bg-amber-50 text-amber-600", text: "text-amber-600" };
  return { label: "Waiting for C&F", icon: ClockIcon, tone: "bg-amber-50 text-amber-600", text: "text-amber-600" };
}

// ─── Motion: small, friendly animations (switched off for "reduce motion" users) ───
export function MotionStyles() {
  return <style>{`
@keyframes dx-rise{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
@keyframes dx-pop{0%{opacity:0;transform:scale(.5)}70%{opacity:1;transform:scale(1.12)}100%{transform:scale(1)}}
@keyframes dx-bob{from{transform:translateY(0)}to{transform:translateY(-4px)}}
@keyframes dx-drop{0%{opacity:0;transform:translateY(-60px)}60%{opacity:1;transform:translateY(6px)}80%{transform:translateY(-3px)}100%{transform:none}}
@keyframes dx-tape{from{opacity:0;transform:scaleX(0)}to{opacity:1;transform:scaleX(1)}}
@keyframes dx-out{to{opacity:0;transform:scale(.96)}}
.dx-rise{animation:dx-rise .4s ease-out both}
.dx-pop{animation:dx-pop .45s ease-out both}
.dx-bob{animation:dx-bob .9s ease-in-out infinite alternate}
.dx-drop{animation:dx-drop .8s cubic-bezier(.2,.8,.3,1) both}
.dx-tape{transform-box:fill-box;transform-origin:left center;animation:dx-tape .45s .75s ease-out both}
.dx-out{animation:dx-out .5s .7s ease-in forwards}
.dx-press{transition:transform .12s ease}
.dx-press:active{transform:scale(.96)}
@media (prefers-reduced-motion: reduce){.dx-rise,.dx-pop,.dx-bob,.dx-drop,.dx-tape,.dx-out{animation:none}}
`}</style>;
}

// Our own 3D cardboard box (no stock emoji). animateTape = tape slides across when shown.
export function Box3D({ className = "h-12 w-12", animateTape = false }: { className?: string; animateTape?: boolean }) {
  return <svg viewBox="0 0 64 64" className={className} aria-hidden>
    <ellipse cx="32" cy="58" rx="22" ry="4" fill="#0f172a" opacity=".12" />
    <path d="M32 8 56 20 32 32 8 20Z" fill="#E9B979" />
    <path d="M8 20 32 32 32 58 8 46Z" fill="#CB8C4C" />
    <path d="M32 32 56 20 56 46 32 58Z" fill="#AE7137" />
    <g className={animateTape ? "dx-tape" : undefined}>
      <path d="M17 15.5 23 12.5 47 24.5 41 27.5Z" fill="#F6E2BC" />
      <path d="M41 27.5 47 24.5 47 35.5 41 38.5Z" fill="#DDB57C" />
    </g>
    <path d="M32 32 32 58" stroke="#8F5A2A" strokeWidth=".8" />
    <path d="M8 20 32 32 56 20" fill="none" stroke="#F4D3A0" strokeWidth=".8" />
  </svg>;
}

// Short phone buzz on success, where the phone supports it.
export function buzz(pattern: number | number[] = 40) {
  try { navigator.vibrate?.(pattern); } catch { /* not supported */ }
}

// Number that counts up from 0 to its value (for the home stats).
export function CountUp({ value, format = (n: number) => String(n) }: { value: number; format?: (n: number) => string }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) { setShown(value); return; }
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / 700);
      setShown(Math.round(value * (1 - Math.pow(1 - t, 3))));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return <>{format(shown)}</>;
}
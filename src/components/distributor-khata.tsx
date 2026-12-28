"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowDownLeftIcon, ArrowUpRightIcon, BookOpenTextIcon, HourglassMediumIcon } from "@phosphor-icons/react";
import { CountUp, MotionStyles, orderNumber, rupees, type InboxOrder } from "@/components/distributor-shared";

type Entry = { id: string; orderId: string; type: "DEBIT" | "CREDIT"; amountPaise: number; balanceAfterPaise: number; createdAt: string };
type Book = { storeId: string; storeName: string; balancePaise: number; entries: Entry[] };

const when = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

// Simple Khata for the distributor: how much is due, what is waiting, and the history.
export function DistributorKhata() {
  const [books, setBooks] = useState<Book[] | null>(null);
  const [waiting, setWaiting] = useState<InboxOrder[]>([]);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/khata/mine", { cache: "no-store" });
      const data = await response.json().catch(() => ({ message: "Server did not answer. Please try again." }));
      if (!response.ok) throw new Error(data?.message || "Could not load your Khata");
      setBooks(data);
      setError("");
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load your Khata");
    }
    fetch("/api/orders/distributor-inbox", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : []))
      .then((orders: InboxOrder[]) => setWaiting(orders.filter((o) => o.status === "PENDING_OTP" && o.paymentMode === "PAY_LATER")))
      .catch(() => {});
  }, []);

  useEffect(() => { load(); }, [load]);

  const due = (books ?? []).reduce((sum, book) => sum + book.balancePaise, 0);
  const entries = (books ?? []).flatMap((book) => book.entries).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const waitingTotal = waiting.reduce((sum, order) => sum + order.totalPaise, 0);

  return <div className="space-y-5 pb-6">
    <MotionStyles />
    <header className="dx-rise px-1">
      <h1 className="text-4xl font-black tracking-tight text-slate-900">Khata</h1>
      <p className="mt-1 text-slate-500">Your pay-later account</p>
    </header>

    {error && <div role="alert" className="flex items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}<button type="button" onClick={load} className="shrink-0 font-bold underline">Try again</button></div>}

    {!books && !error && <div className="space-y-3" aria-label="Loading">
      <div className="h-36 animate-pulse rounded-3xl bg-slate-200/70" />
      {[0, 1, 2].map((n) => <div key={n} className="h-16 animate-pulse rounded-2xl bg-slate-200/70" />)}
    </div>}

    {books && <>
      <section className="dx-rise relative overflow-hidden rounded-[1.75rem] bg-gradient-to-br from-slate-900 via-slate-800 to-blue-900 p-6 text-white shadow-lg">
        <span className="absolute -bottom-16 -right-10 h-48 w-48 rounded-full bg-white/10" aria-hidden />
        <p className="relative text-base font-medium text-slate-300">Total due</p>
        <p className="relative mt-1 text-5xl font-black leading-tight"><CountUp value={due} format={rupees} /></p>
        <p className="relative mt-2 text-sm text-slate-300">{due > 0 ? "Amount to pay for orders taken on Khata" : "Nothing due. All clear!"}</p>
        {books.length > 1 && <p className="relative mt-3 text-xs text-slate-400">{books.map((book) => `${book.storeName}: ${rupees(book.balancePaise)}`).join(" · ")}</p>}
      </section>

      {waiting.length > 0 && <Link href="/storefront/orders" className="dx-rise dx-press flex items-center gap-3 rounded-2xl bg-amber-50 p-4 ring-1 ring-amber-200">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700"><HourglassMediumIcon className="h-6 w-6" weight="fill" /></span>
        <span className="min-w-0 flex-1">
          <span className="block font-bold text-slate-900">{waiting.length} order{waiting.length === 1 ? "" : "s"} waiting for your approval · {rupees(waitingTotal)}</span>
          <span className="block text-sm text-slate-600">Added to Khata only after you approve</span>
        </span>
      </Link>}

      <section className="dx-rise" style={{ animationDelay: "80ms" }}>
        <h2 className="mb-3 px-1 text-2xl font-bold text-slate-900">History</h2>
        {entries.length === 0
          ? <div className="flex flex-col items-center gap-2 rounded-3xl bg-white py-10 text-slate-500 ring-1 ring-slate-200"><BookOpenTextIcon className="h-10 w-10 text-slate-300" /><span>No Khata entries yet</span></div>
          : <ul className="space-y-2">{entries.map((entry, index) => {
              const paid = entry.type === "CREDIT";
              return <li key={entry.id} className="dx-rise" style={{ animationDelay: `${Math.min(index, 10) * 30}ms` }}>
                <Link href={entry.orderId ? `/storefront/orders/${entry.orderId}` : "#"} className="dx-press flex items-center gap-3 rounded-2xl bg-white p-3 ring-1 ring-slate-200">
                  <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${paid ? "bg-emerald-50 text-emerald-600" : "bg-red-50 text-red-600"}`}>
                    {paid ? <ArrowDownLeftIcon className="h-6 w-6" weight="bold" /> : <ArrowUpRightIcon className="h-6 w-6" weight="bold" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold text-slate-900">{paid ? "Payment received" : `Order ${entry.orderId ? orderNumber(entry.orderId) : ""}`}</span>
                    <span className="block text-sm text-slate-500">{when(entry.createdAt)} · Balance {rupees(entry.balanceAfterPaise)}</span>
                  </span>
                  <span className={`shrink-0 font-bold ${paid ? "text-emerald-600" : "text-red-600"}`}>{paid ? "−" : "+"}{rupees(entry.amountPaise)}</span>
                </Link>
              </li>;
            })}</ul>}
      </section>
    </>}
  </div>;
}
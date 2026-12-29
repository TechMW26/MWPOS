"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ChevronRight, Store } from "lucide-react";

// C&F home: "N new distributors to confirm" when its ASMs added some.
export function PendingDistributorsBanner() {
  const [count, setCount] = useState(0);
  useEffect(() => {
    Promise.all([
      fetch("/api/distributors", { cache: "no-store" }).then((r) => (r.ok ? r.json() : [])),
      fetch("/api/auth/session", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)),
    ]).then(([list, session]) => {
      const uid = session?.user?.uid;
      const items = Array.isArray(list) ? list : [];
      setCount(items.filter((item: { approvalStatus?: string; approvalBy?: string; approvalCfId?: string }) => item.approvalStatus === "PENDING" && item.approvalBy === "C_AND_F" && item.approvalCfId === uid).length);
    }).catch(() => setCount(0));
  }, []);
  if (!count) return null;
  return (
    <Link href="/cf/distributors" className="mb-4 flex items-center gap-3 rounded-2xl border-2 border-amber-300 bg-amber-50 p-4 text-amber-900 shadow-sm">
      <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-200"><Store className="h-5 w-5" /></span>
      <span className="flex-1">
        <span className="block font-extrabold">{count} new distributor{count === 1 ? "" : "s"} to confirm</span>
        <span className="block text-xs">Added by your ASMs. Tap to check and confirm.</span>
      </span>
      <ChevronRight className="h-5 w-5" />
    </Link>
  );
}

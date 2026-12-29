"use client";

import { useEffect, useState } from "react";
import { PhoneIcon, UserCircleIcon } from "@phosphor-icons/react";

type MyAsm = { code: string | null; storeName: string | null; assigned: boolean; asms: { name: string; phone: string | null; altPhone?: string | null }[] };

// "Your ASM" card on the distributor home: who looks after you + call button.
export function MyAsmCard() {
  const [data, setData] = useState<MyAsm | null>(null);

  useEffect(() => {
    fetch("/api/distributors/my-asm", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setData(d))
      .catch(() => setData(null));
  }, []);

  if (!data) return null;
  const asms = data.asms.slice(0, 3);

  return <section className="dx-rise rounded-3xl bg-white p-4 shadow-sm ring-1 ring-slate-200" style={{ animationDelay: "160ms" }}>
    <div className="mb-3 flex items-center justify-between gap-2">
      <h2 className="text-lg font-bold text-slate-900">Your ASM</h2>
      {data.code && <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold tracking-wide text-slate-600">Your code: {data.code}</span>}
    </div>
    {asms.length === 0 && <p className="text-sm text-slate-500">No ASM is assigned to you yet. Please call the office.</p>}
    <div className="space-y-2">
      {asms.map((asm, index) => <div key={`${asm.name}-${index}`} className="flex items-center gap-3">
        <UserCircleIcon className="h-11 w-11 shrink-0 text-blue-700" weight="fill" />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-bold text-slate-900">{asm.name}</span>
          <span className="block text-sm text-slate-500">{asm.phone ?? "No phone number"}</span>
          {asm.altPhone && <a href={`tel:${asm.altPhone}`} className="block text-xs font-semibold text-blue-700">Alternate: {asm.altPhone}</a>}
        </span>
        {asm.phone && <a href={`tel:${asm.phone}`} className="dx-press flex shrink-0 items-center gap-1 rounded-xl bg-emerald-600 px-3 py-2 text-sm font-bold text-white"><PhoneIcon className="h-4 w-4" weight="fill" />Call</a>}
      </div>)}
    </div>
  </section>;
}
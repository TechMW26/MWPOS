'use client';

import { fetchWithTimeout, SLOW_SERVER_MESSAGE } from '@/lib/client/fetch-timeout';
import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Loader2, Plus, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { SalesRegion } from '@/lib/regions/region-types';

export type RegionConflict = { region: string; label: string; uid: string; name: string };
export type RegionRow = { key: number; state: string; regionId: string };

type CreateResult =
  | { ok: true; user: Record<string, unknown> & { region?: Record<string, unknown> | null } }
  | { ok: false; conflicts: RegionConflict[] };

// POST /api/users. A 409 REGION_TAKEN comes back as { ok: false, conflicts } so the
// page can ask "replace?" and call again with takeover = true.
export async function createUserChecked(body: Record<string, unknown>, takeover = false): Promise<CreateResult> {
  const res = await fetchWithTimeout('/api/users', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...body, takeover }),
  });
  const data = await res.json().catch(() => null);
  if (res.status === 409 && data?.code === 'REGION_TAKEN') return { ok: false, conflicts: Array.isArray(data.conflicts) ? data.conflicts : [] };
  if (res.status === 504 || res.status === 502) throw new Error(SLOW_SERVER_MESSAGE);
  if (!res.ok) throw new Error(data?.message || 'Failed to create user');
  return { ok: true, user: data };
}

// Short line for the success message after a create.
export function regionResultText(role: string, region: Record<string, unknown> | null | undefined): string {
  if (!region) return '';
  const parts: string[] = [];
  if (typeof region.warning === 'string') parts.push(`Note: ${region.warning}`);
  if (role === 'ASM' && typeof region.cfName === 'string') parts.push(`Linked to C&F ${region.cfName}`);
  if (role === 'C_AND_F' && Number(region.linked) > 0) parts.push(`${region.linked} ASM(s) linked`);
  if (Number(region.distributorsMoved) > 0) parts.push(`${region.distributorsMoved} distributor(s) moved`);
  if (Number(region.asmsMoved) > 0) parts.push(`${region.asmsMoved} ASM(s) moved`);
  if (Number(region.ordersMoved) > 0) parts.push(`${region.ordersMoved} open order(s) moved`);
  return parts.join(' \u00B7 ');
}

// Big warning card: someone already holds this region. Yes / No, and an X in the corner.
export function RegionTakeoverDialog({ open, role, newName, conflicts, busy, onYes, onNo }: {
  open: boolean; role: 'ASM' | 'C_AND_F'; newName: string; conflicts: RegionConflict[]; busy: boolean; onYes: () => void; onNo: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && !busy) onNo(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busy, onNo]);
  if (!open) return null;

  const roleName = role === 'ASM' ? 'ASM' : 'C&F';
  const existing = Array.from(new Set(conflicts.map((conflict) => conflict.name)));
  if (typeof document === 'undefined') return null;
  // Own layer on <body>, above every form modal, so it is never hidden behind the form.
  return createPortal(<div className="fixed inset-0 z-[300] flex items-center justify-center bg-black/60 p-4" role="alertdialog" aria-modal="true" aria-labelledby="region-takeover-title">
    <div className="relative w-full max-w-lg rounded-3xl bg-white p-6 shadow-2xl">
      <button type="button" onClick={onNo} disabled={busy} aria-label="Close" className="absolute right-3 top-3 flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-700 hover:bg-slate-200 disabled:opacity-50"><X className="h-5 w-5" /></button>
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100"><AlertTriangle className="h-8 w-8 text-amber-600" /></div>
      <h2 id="region-takeover-title" className="mt-4 pr-10 text-xl font-extrabold text-slate-900">This region already has a {roleName}</h2>
      <ul className="mt-3 space-y-2">
        {conflicts.map((conflict) => <li key={`${conflict.uid}-${conflict.region}`} className="rounded-xl bg-amber-50 px-3 py-2 text-sm"><span className="font-bold text-slate-900">{conflict.label}</span><span className="text-slate-600"> {'\u2192'} {conflict.name}</span></li>)}
      </ul>
      <p className="mt-4 text-sm leading-relaxed text-slate-700">
        One region can have only one {roleName}. If you add <b>{newName || `the new ${roleName}`}</b>:
      </p>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-700">
        <li><b>{existing.join(', ')}</b> will be removed from {conflicts.length > 1 ? 'these regions' : 'this region'}.</li>
        {role === 'ASM'
          ? <li>All existing distributors of {conflicts.length > 1 ? 'these regions' : 'this region'} will be assigned to the new ASM.</li>
          : <li>All ASMs, distributors and open orders of {conflicts.length > 1 ? 'these regions' : 'this region'} will move to the new C&amp;F.</li>}
      </ul>
      <p className="mt-4 font-bold text-slate-900">Do you want to continue?</p>
      <div className="mt-4 grid grid-cols-2 gap-3">
        <Button type="button" variant="outline" onClick={onNo} disabled={busy} className="h-12 text-base">No</Button>
        <Button type="button" onClick={onYes} disabled={busy} className="h-12 bg-amber-600 text-base hover:bg-amber-700">
          {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Yes, add {roleName}
        </Button>
      </div>
    </div>
  </div>, document.body);
}

// State -> Region rows. Used where an ASM or C&F is created: their territory
// becomes all districts of the chosen regions.
export function RegionPicker({ rows, onChange, regions, manageHref }: { rows: RegionRow[]; onChange: (rows: RegionRow[]) => void; regions: SalesRegion[]; manageHref: string }) {
  const update = (key: number, patch: Partial<RegionRow>) => onChange(rows.map((row) => row.key === key ? { ...row, ...patch } : row));
  const states = Array.from(new Set(regions.map((region) => region.state))).sort();
  if (regions.length === 0) {
    return <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
      No regions yet. First create a region (State, its name and its districts) in <a href={manageHref} className="font-bold underline">Regions</a>, then add the person here.
    </div>;
  }
  return <div className="space-y-3">
    <div className="flex items-center justify-between">
      <p className="text-sm font-semibold">Regions ({rows.length})</p>
      <Button type="button" variant="outline" size="sm" onClick={() => onChange([...rows, { key: Date.now(), state: '', regionId: '' }])}><Plus className="mr-1 h-3.5 w-3.5" />Add region</Button>
    </div>
    {rows.map((row, index) => {
      const region = regions.find((item) => item.id === row.regionId);
      const chosenElsewhere = new Set(rows.filter((item) => item.key !== row.key).map((item) => item.regionId));
      return <div key={row.key} className="space-y-2 rounded-md border bg-muted/20 p-3">
        <div className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
          <div>
            <label className="mb-1 block text-xs font-medium">State {index + 1}</label>
            <select className="flex h-9 w-full rounded-md border border-input bg-background px-2 text-sm" value={row.state} onChange={(event) => update(row.key, { state: event.target.value, regionId: '' })}>
              <option value="">Select state</option>
              {states.map((state) => <option key={state} value={state}>{state}</option>)}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">Region</label>
            <select className="flex h-9 w-full rounded-md border border-input bg-background px-2 text-sm" value={row.regionId} disabled={!row.state} onChange={(event) => update(row.key, { regionId: event.target.value })}>
              <option value="">{row.state ? 'Select region' : 'Select state first'}</option>
              {regions.filter((item) => item.state === row.state && !chosenElsewhere.has(item.id)).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </div>
          <Button type="button" variant="ghost" size="sm" className="h-9 w-9 p-0 text-destructive" disabled={rows.length === 1} onClick={() => onChange(rows.filter((item) => item.key !== row.key))} aria-label="Remove region"><Trash2 className="h-4 w-4" /></Button>
        </div>
        {region && <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-muted-foreground">Districts:</span>
          {region.districts.map((district) => <span key={district} className="rounded-full bg-background px-2 py-0.5 font-medium ring-1 ring-border">{district}</span>)}
        </div>}
      </div>;
    })}
  </div>;
}

export function regionRowsToIds(rows: RegionRow[]): string[] {
  return Array.from(new Set(rows.map((row) => row.regionId).filter(Boolean)));
}
